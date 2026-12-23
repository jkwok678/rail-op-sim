import {
	DEFAULT_MAIN_SPEED,
	ExitType,
	Platform,
	SignalType,
	StraightType,
} from "@rail-op-sim/shared";
import type { LessonCard } from "#/lib/lesson";
import {
	type FaultKind,
	type PracticeLine,
	platformsOf,
	runsEast,
	STATION_SQUARES,
} from "#/lib/practiceLine";
import { shortcutDisplay } from "#/lib/shortcuts";
import type { AddKind, EditorState } from "#/store/editor-store";

/**
 * why: as in the first tutorial, the step is worked out from the railway each
 * time and never counted, so undo, mistakes and working ahead are all safe.
 */

export type BuildEditor = Pick<
	EditorState,
	| "tool"
	| "selectedKind"
	| "selectedSubtype"
	| "sectionStart"
	| "sectionTracks"
	| "directionStart"
	| "directionMode"
	| "trackStatus"
>;

export interface BuildSession {
	introRead: boolean;
	line: PracticeLine;
	editor: BuildEditor;
}

interface Step {
	title: string;
	done: (session: BuildSession) => boolean;
	text: (session: BuildSession) => string;
}

/** why: the outer two straights keep the platforms clear of the signals. */
const STATION_LENGTH = 4;

const key = shortcutDisplay;

interface Piece {
	kind: AddKind;
	/** why: the palette's own words, so that the user finds the button. */
	button: string;
	subtype: string;
	tile: string;
}

/** why: the palette names its tiles by code, so the text gives the code and says what it looks like. */
const PIECES = {
	westExit: {
		kind: "exit",
		button: "Exit",
		subtype: ExitType.EXITLEFT,
		tile: "the one with its dots on the left",
	},
	eastExit: {
		kind: "exit",
		button: "Exit",
		subtype: ExitType.EXITRIGHT,
		tile: "the one with its dots on the right",
	},
	straight: {
		kind: "straight",
		button: "Straight",
		subtype: StraightType.STRAIGHTH,
		tile: "the level one",
	},
	signal: {
		kind: "signal",
		button: "Signal",
		subtype: SignalType.SIGNALRIGHT,
		tile: "the level one with its light above the track",
	},
	platform: {
		kind: "platform",
		button: "Platform",
		subtype: `PLATFORM_${Platform.UP}_SET`,
		tile: "the one above the track",
	},
} as const satisfies Record<string, Piece>;

/** why: says only what is left to press, so that the text moves on with the user. */
function place(editor: BuildEditor, piece: Piece, where: string): string {
	const { kind, button, subtype, tile } = piece;
	const open = editor.tool === "add";
	if (open && editor.selectedKind === kind) {
		return editor.selectedSubtype === subtype
			? `Click ${where}.`
			: `Choose ${subtype}, ${tile}. Then click ${where}.`;
	}
	const start = !open
		? `Choose Add (${key("toolAdd")}) in the toolbar, then ${button}`
		: editor.selectedKind
			? `Press the back arrow in the Add panel, then choose ${button}`
			: `In the Add panel, choose ${button}`;
	return `${start} and ${subtype}, ${tile}. Then click ${where}.`;
}

const NEXT_SQUARE = "the next square to the right";

const FAULTS: Record<FaultKind, string> = {
	unjoined: "does not join the line",
	wrongWaySignal:
		"is a signal facing the wrong way, and trains going right would run past it",
	extraSignal: "is a third signal, and this line only needs two",
	shortStation: "is a signal, but the station needs more track before it",
	earlyExit: "is an exit, but the line is not finished",
	otherPiece: "is not a piece this line needs",
};

const removeHint = ({ tool }: BuildEditor): string =>
	tool === "add"
		? "Right-click it to take it away."
		: `Choose Add (${key("toolAdd")}), then right-click it to take it away.`;

function westEndText({ line, editor }: BuildSession): string {
	const { westExit, straight, signal } = PIECES;
	if (line.pieces.length === 0) {
		return `Trains come in here. ${place(editor, westExit, "an empty square on the left of the map")}`;
	}
	return line.pieces.length === 1
		? `Next, one piece of straight track. ${place(editor, straight, NEXT_SQUARE)}`
		: `Now a signal, to hold trains outside the station. ${place(editor, signal, NEXT_SQUARE)}`;
}

function stationText({ line, editor }: BuildSession): string {
	const left = STATION_LENGTH - line.station.length;
	const pieces = left === 1 ? "one more straight" : `${left} more straights`;
	return `The station needs ${pieces}. ${place(editor, PIECES.straight, NEXT_SQUARE)}`;
}

function eastEndText({ line, editor }: BuildSession): string {
	const { straight, signal, eastExit } = PIECES;
	if (line.signals.length < 2) {
		return `A second signal holds trains at the station until the way out is clear. ${place(editor, signal, NEXT_SQUARE)}`;
	}
	return line.pieces.at(-1)?.data.kind === "signal"
		? `One more straight. ${place(editor, straight, NEXT_SQUARE)}`
		: `Trains leave here. ${place(editor, eastExit, NEXT_SQUARE)}`;
}

function platformText({ line, editor }: BuildSession): string {
	const { platform } = PIECES;
	return platformsOf(line).length === 0
		? `Trains can only call where there is a platform. ${place(editor, platform, "one of the middle two straights between the signals")}`
		: `A train is two squares long, so it needs one more. ${place(editor, platform, "the straight beside the first platform")}`;
}

/** why: a timetable books the name, so both platforms must answer to one. */
function stationName(line: PracticeLine): string | null {
	const names = new Set(
		platformsOf(line).map(
			(track) => track.getText()?.getReadableText().trim() ?? "",
		),
	);
	const [name] = names;
	return names.size === 1 && name ? name : null;
}

const nameText = ({ editor }: BuildSession): string =>
	editor.tool === "text"
		? "Click a platform and type a name, such as Elmfield. Platforms side by side share it."
		: `A timetable needs a name to call at. Choose Add text (${key("toolText")}), then click a platform.`;

function speedText({ editor }: BuildSession): string {
	if (editor.tool !== "section") {
		return `Track starts at ${DEFAULT_MAIN_SPEED} km/h. To set a limit, choose Set speed & length (${key("toolSection")}), then click the exit at each end.`;
	}
	if (editor.sectionTracks.length > 0) {
		return "Type a lower speed in the panel, such as 100, and press Apply.";
	}
	return editor.sectionStart
		? "Now click the piece where the limit ends, such as the other exit."
		: "Click the piece where the limit starts, such as the exit on the left.";
}

const somethingElse = ({ editor }: BuildSession): string => {
	const at = editor.trackStatus?.firstIssue;
	const where = at ? ` at (${at.gx}, ${at.gy})` : "";
	return `Your line is right, but something else on the map${where} is not finished. The status bar says what. If you do not need it: ${removeHint(editor)}`;
};

function directionText(session: BuildSession): string {
	const { line, editor } = session;
	const { trackStatus } = editor;
	if (!trackStatus?.connected || trackStatus.unnamed > 0 || runsEast(line)) {
		return somethingElse(session);
	}
	if (editor.tool !== "direction") {
		return `Last, say which way trains run. Choose Set direction (${key("toolDirection")}), then click the exit on the left and the exit on the right.`;
	}
	if (editor.directionMode === "erase") {
		return `Turn off Erase directions (${key("toggleEraseMode")}) first.`;
	}
	return editor.directionStart
		? "Now click the exit on the right."
		: "Click the exit on the left first. The arrows run from the first click to the second.";
}

const STEPS: readonly Step[] = [
	{
		title: "Welcome",
		done: ({ introRead }) => introRead,
		text: () =>
			"You will build a line with one station, for trains running from left to right. Each click places one piece. If you slip, right-click a piece to take it away, or use Undo.",
	},
	{
		title: "The way in",
		done: ({ line }) => line.signals.length > 0,
		text: westEndText,
	},
	{
		title: "The station track",
		done: ({ line }) =>
			line.station.length >= STATION_LENGTH || line.signals.length > 1,
		text: stationText,
	},
	{
		title: "The way out",
		done: ({ line }) => line.eastExit !== null,
		text: eastEndText,
	},
	{
		title: "Add two platforms",
		done: ({ line }) => platformsOf(line).length >= STATION_SQUARES,
		text: platformText,
	},
	{
		title: "Name the station",
		done: ({ line }) => stationName(line) !== null,
		text: nameText,
	},
	{
		title: "Set a speed limit",
		done: ({ line }) =>
			line.pieces.some((t) => t.getTrackMainSpeed() !== DEFAULT_MAIN_SPEED),
		text: speedText,
	},
	{
		title: "Set the direction",
		done: ({ line, editor }) =>
			runsEast(line) && editor.trackStatus?.complete === true,
		text: directionText,
	},
	{
		title: "That's it",
		done: () => false,
		text: ({ line }) =>
			`Your railway is complete, and trains can call at ${stationName(line)}. Next it needs a timetable to say when they run.`,
	},
];

export const BUILD_STEPS = STEPS.length;

export function buildCard(session: BuildSession): LessonCard {
	const { line, editor } = session;
	const index = STEPS.findIndex(({ done }) => !done(session));
	const step = STEPS[index];
	if (!step) throw new Error("The last tutorial step is never done.");
	return {
		step: index + 1,
		title: step.title,
		text:
			line.fault && session.introRead
				? `Piece ${line.pieces.length + 1} from the left ${FAULTS[line.fault]}. ${removeHint(editor)}`
				: step.text(session),
		stuck: false,
		canRestart: line.pieces.length > 0,
	};
}
