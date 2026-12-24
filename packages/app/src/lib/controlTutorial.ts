import type { SimView, TrainView } from "@rail-op-sim/shared";
import type { LessonCard } from "#/lib/lesson";
import { shortcutDisplay } from "#/lib/shortcuts";
import {
	cancelOffFirst,
	hasArrived,
	operateHints,
	routeSetThrough,
	sessionProblem,
	type TutorialSession,
} from "#/lib/tutorial";

/**
 * why: worked out from the session each time, like the other tutorials. The
 * cells and names here are those of `scenarios/tutorial`.
 */

const EAST_LINK = 5;
const SIGNAL_1 = 4;
const SIGNAL_2 = 12;
const LAST_PLATFORM = 10;
const STOP_INDEX = 1;

export interface ControlProgress {
	introRead: boolean;
	/** why: it stands only until it is let past, and a later step must not lead back here. */
	heldAtSignal: boolean;
	/** why: running past on a route teaches nothing, so the two ways past are told apart. */
	passed: "no" | "byHand" | "onRoute";
	handedBack: boolean;
	trainSeen: boolean;
}

export const NOTHING_CONTROLLED: ControlProgress = {
	introRead: false,
	heldAtSignal: false,
	passed: "no",
	handedBack: false,
	trainSeen: false,
};

const frontOf = (train: TrainView): number => train.segs.at(-1)?.gx ?? 0;

/** why: no view means a fresh session, which starts the lesson over but need not be introduced again. */
export function noteControl(
	progress: ControlProgress,
	_before: SimView | null,
	after: SimView | null,
): ControlProgress {
	if (!after) return { ...NOTHING_CONTROLLED, introRead: progress.introRead };
	const [train] = after.trains;
	const next = {
		...progress,
		introRead: progress.introRead || after.run !== "prestart",
		trainSeen: progress.trainSeen || train !== undefined,
	};
	if (!train) return next;
	if (next.passed === "no" && frontOf(train) >= SIGNAL_1) {
		next.passed = train.signallerControl ? "byHand" : "onRoute";
	}
	return {
		...next,
		heldAtSignal: next.heldAtSignal || train.wait === "signal",
		handedBack: next.passed === "byHand" && !train.signallerControl,
	};
}

const key = shortcutDisplay;

const trainIn = ({ view }: TutorialSession): TrainView | undefined =>
	view?.trains[0];

const menu = (item: string) => `Right-click the train and choose ${item}.`;

function holdText({ view }: TutorialSession): string {
	if (view?.routes.length) {
		return `Signal 1 must stay red for this one. Turn on Cancel (${key("routeCancel")}), right-click where the route starts, then turn Cancel off.`;
	}
	if (view?.run === "prestart") {
		return `Do not set a route. Press Faster (${key("operateFaster")}) once for 2× speed, then press Run (${key("operateRunPause")}).`;
	}
	return "1T01 is coming in at West. It will stop at Signal 1, because the signal is red.";
}

function passText({ view, cancelArmed }: TutorialSession): string {
	const train = view?.trains[0];
	const cancelFirst = cancelOffFirst(cancelArmed);
	return train?.signallerControl
		? `${cancelFirst}${menu("Pass Red Signal")} It goes past this one signal only, and does not stop at Elmfield by itself while you drive.`
		: `${cancelFirst}${menu("Take Signaller Control")}`;
}

function handBackText(session: TutorialSession): string {
	const train = trainIn(session);
	const cancelFirst = cancelOffFirst(session.cancelArmed);
	if (train && train.speedKmh > 0) {
		return `${cancelFirst}Now stop the train before it runs past Elmfield. ${menu("Stop")} Its timetable can only take over once it stands still.`;
	}
	return `${cancelFirst}${menu("Restore Timetable Control")} It then goes on to call at Elmfield by itself.`;
}

function leaveText({ view, cancelArmed }: TutorialSession): string {
	const onItsWay =
		routeSetThrough(
			view,
			{ at: { gx: SIGNAL_2, gy: 0 }, exit: EAST_LINK },
			{ gx: SIGNAL_2 + 1, gy: 0 },
		) || view?.trains.some((train) => frontOf(train) >= SIGNAL_2);
	return onItsWay
		? "The route is set. 1T01 leaves as soon as its time at Elmfield is up."
		: `${cancelOffFirst(cancelArmed)}Signal 2 works as normal. Click Signal 2, then the end of the line at East.`;
}

interface Step {
	title: string;
	done: (progress: ControlProgress, session: TutorialSession) => boolean;
	text: (session: TutorialSession) => string;
}

const STEPS: readonly Step[] = [
	{
		title: "When a timetable is not enough",
		done: (p) => p.introRead,
		text: () =>
			"Trains drive themselves, but sometimes you must step in: a signal fails, or a train breaks down. Imagine Signal 1 is stuck at red. You will take 1T01 past it by hand.",
	},
	{
		title: "Let the train stop",
		done: (p) => p.heldAtSignal,
		text: holdText,
	},
	{
		title: "Drive past the red signal",
		done: (p) => p.passed === "byHand",
		text: passText,
	},
	{
		title: "Give the train back",
		done: (p) => p.handedBack,
		text: handBackText,
	},
	{
		title: "Watch the train call",
		done: (_, { view }) => view !== null && hasArrived(view),
		text: () =>
			"1T01 is back on its timetable, and runs on to Elmfield. It is late, but it makes its stop.",
	},
	{
		title: "Let the train leave",
		done: (p, { view }) => p.trainSeen && view?.trains.length === 0,
		text: leaveText,
	},
	{
		title: "That's it",
		done: () => false,
		text: () =>
			"You can now step in when things go wrong. For real trouble, open Disruptions in the panel and turn on delays or failures. A train that breaks down is mended from the same menu: take control, then Repair Failed Train.",
	},
];

export const CONTROL_STEPS = STEPS.length;

const cannotFinish = (
	{ passed, trainSeen }: ControlProgress,
	view: SimView | null,
): boolean => {
	if (!view || hasArrived(view)) return false;
	if (trainSeen && view.trains.length === 0) return true;
	return view.trains.some(
		(train) =>
			passed === "onRoute" ||
			train.timetableIndex > STOP_INDEX ||
			frontOf(train) > LAST_PLATFORM,
	);
};

export function controlCard(
	progress: ControlProgress,
	session: TutorialSession,
): Omit<LessonCard, "canNext" | "canRestart"> {
	const { view } = session;
	const index = STEPS.findIndex(({ done }) => !done(progress, session));
	const step = STEPS[index];
	if (!step) throw new Error("The last tutorial step is never done.");
	const wrong = sessionProblem(
		session,
		cannotFinish(progress, view),
		progress.passed === "onRoute"
			? "1T01 ran past Signal 1 on a route. Press Start again, and leave the signal red this time."
			: "1T01 has gone past Elmfield or can no longer call there. Press Start again to have another go.",
	);
	return {
		step: index + 1,
		title: step.title,
		text: wrong ?? step.text(session) + operateHints(view),
		stuck: wrong !== null,
	};
}
