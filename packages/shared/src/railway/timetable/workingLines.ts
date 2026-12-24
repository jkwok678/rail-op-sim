import type { CellInfo } from "./locations";
import type { SimTime } from "./time";
import type { Action, ActionOf, Cell } from "./types";
import {
	eventEndTime,
	type Place,
	type Working,
	type WorkingEvent,
} from "./workings";

/** why: only the railway knows a cell's name, and which cells are exits. */
export type CellLookup = (cell: Cell) => CellInfo;

/** why: RailOS puts the other headcode after the words in its text list, but beside the time in its spreadsheet, so it is kept apart. */
export interface WorkingLine {
	time: SimTime;
	words: string;
	otherHeadcode: string | null;
	/** why: a spreadsheet names each row after the first run, so the last run of a shuttle has to say in its own column that it ends. */
	endsShuttle: boolean;
}

interface WordsContext {
	event: WorkingEvent;
	run: number;
	lookup: CellLookup;
	/** why: the event's place, already as text. */
	place: string;
}

type OtherKind = Exclude<Action["kind"], "stop">;

type Words = {
	[K in OtherKind]: (action: ActionOf<K>, context: WordsContext) => string;
};

/** why: written as the performance log writes it, so the two can be compared. */
export const cellText = ({ gx, gy }: Cell): string => `(${gx}, ${gy})`;

const placeText = (place: Place | null, lookup: CellLookup): string => {
	if (place === null) return "an unknown place";
	if (typeof place === "string") return place;
	return lookup(place).name ?? cellText(place);
};

const createdWords = (rear: Cell, { lookup, place }: WordsContext): string =>
	lookup(rear).isExit
		? `Enters at ${placeText(rear, lookup)}`
		: `Created at ${place}`;

/** why: RailOS writes "front" for a rear split as well, which is its mistake. */
const splitWords = (
	end: "front" | "rear",
	{ massPercent = 50, powerPercent = 50 }: ActionOf<"frontSplit" | "rearSplit">,
	place: string,
): string =>
	`Splits from ${end} [mass%-power% = ${massPercent}-${powerPercent}] at ${place} to form`;

/** why: as RailOS, the exits are named together only when they share one name, and listed unless the only one is already given by its cell. */
function exitWords(exits: Cell[], lookup: CellLookup): string {
	const [name, ...otherNames] = new Set(exits.map((e) => lookup(e).name));
	const cells = exits.map(cellText).join(" ");
	if (exits.length === 1 && !name) return `Exits railway at ${cells}`;
	const at = name && otherNames.length === 0 ? ` at ${name}` : "";
	return `Exits railway${at}, allowable exit element(s): ${cells}`;
}

const newServiceFrom = (place: string) => `New service at ${place} from`;
const repeatShuttleFrom = (place: string) =>
	`Repeat shuttle service at ${place} from`;
const formsNewService = (place: string) => `At ${place} forms new service`;

/** why: a record over every kind, so a new kind does not compile until it is given its words. */
const WORDS: Words = {
	startNew: (a, w) => createdWords(a.rear, w),
	startFromSplit: (_, w) => `New service at ${w.place} split from`,
	startNewService: (_, w) => newServiceFrom(w.place),
	startNewShuttle: (a, w) =>
		w.run === 0 ? createdWords(a.rear, w) : repeatShuttleFrom(w.place),
	startShuttle: (_, w) =>
		w.run === 0 ? newServiceFrom(w.place) : repeatShuttleFrom(w.place),
	startFromShuttle: (_, w) => newServiceFrom(w.place),
	pass: (_, w) => `Passes ${w.place}`,
	changeDirection: (_, w) => `Changes direction at ${w.place}`,
	frontSplit: (a, w) => splitWords("front", a, w.place),
	rearSplit: (a, w) => splitWords("rear", a, w.place),
	joinedBy: (_, w) => `Joined at ${w.place} by`,
	changeDescription: (_, w) => `Changes description at ${w.place}`,
	changeMaxSpeed: (a, w) =>
		`Change maximum speed to ${a.maxSpeedKmh} at ${w.place}`,
	finishNewService: (_, w) => formsNewService(w.place),
	finishJoin: (_, w) => `At ${w.place} joins`,
	finishToShuttle: (_, w) => formsNewService(w.place),
	finishRemainHere: (_, w) => `Terminates at ${w.place}`,
	finishExit: (a, w) => exitWords(a.exits, w.lookup),
	finishShuttleRemainHere: (_, w) =>
		w.event.linked
			? formsNewService(w.place)
			: `Terminates shuttle service at ${w.place}`,
	finishShuttleNewService: (_, w) => formsNewService(w.place),
};

function wordsFor<K extends OtherKind>(
	kind: K,
	action: ActionOf<K>,
	context: WordsContext,
): string {
	return WORDS[kind](action, context);
}

function stopLines(
	{ stopTimes }: WorkingEvent,
	place: string,
): [string, SimTime | null][] {
	const { arrive = null, depart = null } = stopTimes ?? {};
	if (arrive !== null && arrive === depart) {
		return [[`Arrives & departs ${place}`, arrive]];
	}
	return [
		[`Arrives at ${place}`, arrive],
		[`Departs from ${place}`, depart],
	];
}

function eventLines(
	event: WorkingEvent,
	previous: WorkingEvent | undefined,
	run: number,
	lookup: CellLookup,
): WorkingLine[] {
	const { action, linked } = event;
	const place = placeText(event.place, lookup);
	const timed: [string, SimTime | null][] =
		action.kind === "stop"
			? stopLines(event, place)
			: [
					[
						wordsFor(action.kind, action, { event, run, lookup, place }),
						// why: a train that stays has no time of its own, so RailOS gives it the one before.
						event.time ?? (previous ? eventEndTime(previous) : null),
					],
				];
	return timed.flatMap(([words, time]) =>
		time === null
			? []
			: [
					{
						time,
						words,
						otherHeadcode: linked?.headcode ?? null,
						endsShuttle:
							action.kind === "finishShuttleRemainHere" && linked === null,
					},
				],
	);
}

/** why: every run of a service gives the same number of lines, in the same order, so a spreadsheet can set them side by side. */
export const workingLines = (
	{ events, run }: Working,
	lookup: CellLookup,
): WorkingLine[] =>
	events.flatMap((event, i) => eventLines(event, events[i - 1], run, lookup));
