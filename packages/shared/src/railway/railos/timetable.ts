/** why: a .ttb names cells and locations, not track, so it converts alone and is checked later against whichever railway it lands on. */

import { SERIALIZED_TIMETABLE_VERSION } from "../timetable/serialization";
import type { SimTime } from "../timetable/time";
import type {
	Action,
	Cell,
	Service,
	Timetable,
	TrainSpec,
} from "../timetable/types";
import { InvalidRailosFileError, railosCell } from "./railway";

export interface RailosTimetableResult {
	timetable: Timetable;
	warnings: string[];
}

const COMMANDS = new Set(
	"Snt Sfs Sns Sns-fsh Snt-sh Sns-sh pas jbo fsp rsp cdt dsc cms Fns Fjo Fer Frh-sh Fns-sh F-nshs Frh".split(
		" ",
	),
);

const stripSpaces = (s: string): string =>
	s.trim().replace(/\s*([,;])\s*/g, "$1");

const timeOf = (s: string): SimTime | null => {
	const m = /^(\d\d):([0-5]\d)/.exec(s);
	return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 : null;
};

/** why: Number() turns "abc" into NaN and "" into 0, which the timetable schema would refuse or misread; this skips the entry instead. */
function numberField(text: string | undefined, what: string): number {
	const n = Number(text);
	if (text === undefined || text.trim() === "" || !Number.isFinite(n)) {
		throw new Error(`${what} "${text ?? ""}" is not a number`);
	}
	return n;
}

/** why: RailOS writes a negative coordinate as N, as in "57-N4". */
function cellFromId(id: string): Cell {
	const m = /^(N?)(\d+)-(N?)(\d+)$/.exec(id.trim());
	if (!m) throw new Error(`bad element ID "${id}"`);
	const h = (m[1] ? -1 : 1) * Number(m[2]);
	const v = (m[3] ? -1 : 1) * Number(m[4]);
	return railosCell(h, v);
}

function trainSpec(parts: string[]): TrainSpec | undefined {
	if (parts.length < 7) return undefined;
	const n = (i: number) => numberField(parts[i], "train figure");
	return {
		startSpeedKmh: n(2),
		maxSpeedKmh: n(3),
		massTonnes: n(4),
		brakeForceTonnes: n(5),
		powerKw: n(6),
		...(parts.length > 7 ? { signallerSpeedKmh: n(7) } : {}),
	};
}

/** why: two times are arrive then depart; a lone time is a departure until a location has been seen, then an arrival. */
function parseStop(
	time: SimTime,
	rest: string,
	seenLocation: boolean,
	w: { warning?: true },
): Action {
	const second = timeOf(rest);
	const [location, dwell] = (second !== null ? rest.slice(6) : rest).split(";");
	if (!location) throw new Error(`missing location in "${rest}"`);
	const timing =
		second !== null
			? { arrive: time, depart: second }
			: seenLocation
				? { arrive: time }
				: { depart: time };
	return {
		kind: "stop",
		location,
		...timing,
		...(dwell ? { minDwellSeconds: numberField(dwell, "dwell") } : {}),
		...w,
	};
}

function startCells(ids: string): { rear: Cell; front: Cell } {
	const [rear, front] = ids.split(" ");
	if (!rear || !front) throw new Error(`incomplete start cells "${ids}"`);
	return { rear: cellFromId(rear), front: cellFromId(front) };
}

type CommandParser = (
	time: SimTime,
	third: string,
	fourth: string,
	w: { warning?: true },
) => Action;

const COMMAND_PARSERS: Readonly<Record<string, CommandParser>> = {
	Snt: (time, third, fourth, w) => ({
		kind: "startNew",
		time,
		...startCells(third),
		...(fourth === "S" ? { signallerControl: true } : {}),
		...w,
	}),
	Sns: (time, third, _fourth, w) => ({
		kind: "startNewService",
		time,
		fromRef: third,
		...w,
	}),
	Sfs: (time, third, _fourth, w) => ({
		kind: "startFromSplit",
		time,
		fromRef: third,
		...w,
	}),
	pas: (time, third, _fourth, w) => ({
		kind: "pass",
		time,
		location: third,
		...w,
	}),
	cdt: (time, _third, _fourth, w) => ({
		kind: "changeDirection",
		time,
		...w,
	}),
	dsc: (time, third, _fourth, w) => ({
		kind: "changeDescription",
		time,
		description: third,
		...w,
	}),
	cms: (time, third, _fourth, w) => ({
		kind: "changeMaxSpeed",
		time,
		maxSpeedKmh: numberField(third, "max speed"),
		...w,
	}),
	fsp: (time, third, _fourth, w) => ({
		kind: "frontSplit",
		time,
		newRef: third,
		...w,
	}),
	rsp: (time, third, _fourth, w) => ({
		kind: "rearSplit",
		time,
		newRef: third,
		...w,
	}),
	jbo: (time, third, _fourth, w) => ({
		kind: "joinedBy",
		time,
		otherRef: third,
		...w,
	}),
	"Snt-sh": (time, third, fourth, w) => ({
		kind: "startNewShuttle",
		time,
		...startCells(third),
		otherRef: fourth,
		...w,
	}),
	"Sns-sh": (time, third, fourth, w) => ({
		kind: "startShuttle",
		time,
		fromRef: fourth,
		otherRef: third,
		...w,
	}),
	"Sns-fsh": (time, third, _fourth, w) => ({
		kind: "startFromShuttle",
		time,
		fromRef: third,
		...w,
	}),
	"F-nshs": (time, third, _fourth, w) => ({
		kind: "finishToShuttle",
		time,
		nextRef: third,
		...w,
	}),
	Fns: (time, third, _fourth, w) => ({
		kind: "finishNewService",
		time,
		nextRef: third,
		...w,
	}),
	Fjo: (time, third, _fourth, w) => ({
		kind: "finishJoin",
		time,
		otherRef: third,
		...w,
	}),
	Fer: (time, third, _fourth, w) => ({
		kind: "finishExit",
		time,
		exits: third.split(" ").filter(Boolean).map(cellFromId),
		...w,
	}),
	"Frh-sh": (time, third, _fourth, w) => ({
		kind: "finishShuttleRemainHere",
		time,
		otherRef: third,
		...w,
	}),
	"Fns-sh": (time, third, fourth, w) => ({
		kind: "finishShuttleNewService",
		time,
		otherRef: third,
		nextRef: fourth,
		...w,
	}),
};

const TWO_ARG_COMMANDS = new Set(["Snt-sh", "Sns-sh", "Fns-sh"]);

function parseCommand(
	word: string,
	time: SimTime,
	third: string | undefined,
	fourth: string | undefined,
	w: { warning?: true },
): Action {
	const parser = COMMAND_PARSERS[word];
	if (!parser) throw new Error(`Unsupported timetable action "${word}"`);
	if (word !== "cdt" && !third) {
		throw new Error(`missing field in "${word}"`);
	}
	if (TWO_ARG_COMMANDS.has(word) && !fourth) {
		throw new Error(`missing second field in "${word}"`);
	}
	return parser(time, third ?? "", fourth ?? "", w);
}

function parseAction(field: string, seenLocation: boolean): Action {
	const warning = field.startsWith("W");
	const text = warning ? field.slice(1) : field;
	const w: { warning?: true } = warning ? { warning: true } : {};
	if (text === "Frh") return { kind: "finishRemainHere", ...w };

	const time = timeOf(text);
	if (time === null) throw new Error(`no time in "${field}"`);
	const rest = text.slice(6);
	const [word = "", third, fourth] = rest.split(";");
	if (timeOf(rest) !== null || !COMMANDS.has(word)) {
		return parseStop(time, rest, seenLocation, w);
	}
	return parseCommand(word, time, third, fourth, w);
}

function parseService(entry: string): Service {
	const fields = stripSpaces(entry)
		.split(",")
		.filter((f) => f !== "");
	const [header, ...restFields] = fields;
	if (!header) throw new Error("empty service entry");
	const info = header.split(";");
	const [ref] = info;
	if (!ref) throw new Error(`missing service ref in "${header}"`);
	const actions: Action[] = [];
	let repeat: Service["repeat"];
	let seen = false;
	for (const field of restFields) {
		if (field.startsWith("R;")) {
			const [, mins, digits, count] = field.split(";");
			repeat = {
				intervalMinutes: numberField(mins, "repeat interval"),
				headcodeIncrement: numberField(digits, "repeat increment"),
				count: numberField(count, "repeat count"),
			};
			continue;
		}
		const action = parseAction(field, seen);
		if (action.kind === "stop" || action.kind === "pass") seen = true;
		actions.push(action);
	}
	// why: key order matches what the editor writes, so a round-trip does not reshuffle the object.
	const spec = trainSpec(info);
	return {
		ref,
		...(info[1] ? { description: info[1] } : {}),
		...(spec ? { train: spec } : {}),
		actions,
		...(repeat ? { repeat } : {}),
	};
}

function openingTime(
	entries: string[],
): { startTime: SimTime; rest: string[] } | null {
	for (const [index, entry] of entries.entries()) {
		const startTime = timeOf(stripSpaces(entry));
		if (startTime === null) continue;
		return { startTime, rest: entries.slice(index + 1) };
	}
	return null;
}

function uniqueRef(ref: string, seen: Set<string>): string {
	if (!seen.has(ref)) return ref;
	for (let n = 2; ; n++) {
		const prefix = `${n}-`;
		const candidate = `${prefix}${ref.slice(-(8 - prefix.length))}`;
		if (!seen.has(candidate)) return candidate;
	}
}

/** why: the caller decodes Latin-1; a bad entry is skipped with a warning, and a file with no start time throws InvalidRailosFileError. */
export function convertRailosTimetable(
	text: string,
	options: { title?: string } = {},
): RailosTimetableResult {
	const warnings: string[] = [];
	const opened = openingTime(text.split("\0"));
	if (opened === null) {
		throw new InvalidRailosFileError(
			"Not a RailOS timetable: no start time found.",
		);
	}
	const { startTime, rest } = opened;
	const services: Service[] = [];
	const seenRefs = new Set<string>();
	for (const raw of rest) {
		const entry = stripSpaces(raw);
		if (entry === "" || /^,*$/.test(entry)) break;
		if (entry.startsWith("*")) continue;
		try {
			const service = parseService(entry);
			const ref = uniqueRef(service.ref, seenRefs);
			if (ref !== service.ref) {
				warnings.push(
					`duplicate service ref "${service.ref}" renamed to "${ref}".`,
				);
				service.ref = ref;
			}
			seenRefs.add(ref);
			services.push(service);
		} catch (error) {
			warnings.push(
				`timetable entry "${entry.slice(0, 40)}…": ${error instanceof Error ? error.message : String(error)}; skipped.`,
			);
		}
	}
	return {
		timetable: {
			version: SERIALIZED_TIMETABLE_VERSION,
			...(options.title ? { title: options.title } : {}),
			startTime,
			services,
		},
		warnings,
	};
}
