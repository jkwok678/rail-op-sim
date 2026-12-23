/** why: RailOS refuses a whole .ttb over one bad entry, so whatever it would refuse is changed or left out here, and always with a warning. */

import { formatSimTime, type SimTime } from "../timetable/time";
import {
	type Action,
	type ActionOf,
	actionTime,
	type Cell,
	createsTrain,
	isFinishAction,
	isStartAction,
	type Repeat,
	type Service,
	type ServiceRef,
	type Timetable,
	type TrainSpec,
} from "../timetable/types";
import { plainText } from "./characters";
import { RAILOS_COMMANDS } from "./timetable";

export interface RailosTimetableText {
	text: string;
	warnings: string[];
}

const END_OF_TIME = 96 * 3600;
const MAX_ENTRY_LENGTH = 9999;
const MAX_DESCRIPTION_LENGTH = 60;

interface Limits {
	least: number;
	most: number;
}

const SPEED: Limits = { least: 10, most: 400 };
const START_SPEED: Limits = { least: 0, most: 400 };
const MASS: Limits = { least: 1, most: 10_000 };
const POWER: Limits = { least: 0, most: 100_000 };
const MASS_SHARE: Limits = { least: 1, most: 99 };
const POWER_SHARE: Limits = { least: 0, most: 100 };
const DWELL: Limits = { least: 30, most: END_OF_TIME };
const REPEAT_MINUTES: Limits = { least: 1, most: 999 };
const REPEAT_INCREMENT: Limits = { least: 0, most: 99 };
const REPEAT_COUNT: Limits = { least: 1, most: 9999 };

/** why: thrown for a part no .ttb can hold; the caller decides how much has to go with it. */
class UnwritableError extends Error {}

/** why: the inverse of the importer's `railosCell`; RailOS counts rows upwards and writes a negative as N. */
function elementId({ gx, gy }: Cell): string {
	const axis = (value: number) => {
		if (!Number.isSafeInteger(value)) {
			throw new UnwritableError("a track position is not a whole number");
		}
		return `${value < 0 ? "N" : ""}${Math.abs(value)}`;
	};
	return `${axis(gx)}-${axis(-gy)}`;
}

/** why: the last four characters are the headcode, and a leading star would turn the service into a comment. */
const isRailosRef = (ref: ServiceRef): boolean =>
	/^[ -~]{0,4}[A-Za-z0-9]{4}$/.test(ref) && !/^[ *]|[,;]/.test(ref);

class ServiceWriter {
	readonly links = new Set<ServiceRef>();
	private readonly notes: string[] = [];
	private seenLocation = false;
	private timesWithSeconds = 0;

	/** why: `standing` is whether the train is at a stop, which is all RailOS has to tell a lone departure from an arrival. */
	constructor(private standing: boolean) {}

	note(text: string): void {
		this.notes.push(text);
	}

	allNotes(): string[] {
		const count = this.timesWithSeconds;
		if (count === 0) return this.notes;
		return [
			...this.notes,
			`${count === 1 ? "1 time" : `${count} times`} lost the seconds; RailOS uses whole minutes.`,
		];
	}

	clock(time: SimTime): string {
		if (!(time >= 0 && time < END_OF_TIME)) {
			throw new UnwritableError("a time is outside 00:00 to 95:59");
		}
		if (time % 60 !== 0) this.timesWithSeconds++;
		return formatSimTime(wholeMinute(time));
	}

	number(value: number, { least, most }: Limits, what: string): string {
		if (!Number.isFinite(value)) {
			throw new UnwritableError(`the ${what} is not a number`);
		}
		const fitted = Math.min(most, Math.max(least, value));
		if (fitted !== value) {
			this.note(
				`the ${what} ${value} was written as ${fitted}, the nearest RailOS allows.`,
			);
		}
		return String(fitted);
	}

	whole(value: number, limits: Limits, what: string): string {
		const rounded = Math.round(value);
		if (Number.isFinite(value) && rounded !== value) {
			this.note(`the ${what} ${value} was rounded; RailOS uses whole numbers.`);
		}
		return this.number(rounded, limits, what);
	}

	ref(ref: ServiceRef): string {
		if (!isRailosRef(ref)) {
			throw new UnwritableError(
				`RailOS cannot use "${ref}" as a service reference, which must be 4 to 8 characters and end in four letters or digits`,
			);
		}
		this.links.add(ref);
		return ref;
	}

	text(text: string, what: string, maxLength = Infinity): string {
		const written = plainText(text).slice(0, maxLength).trim();
		if (written === "") throw new UnwritableError(`the ${what} is empty`);
		if (written !== text) {
			this.note(`the ${what} "${text}" was written as "${written}".`);
		}
		return written;
	}

	location(name: string): string {
		const written = this.text(name, "location");
		if (RAILOS_COMMANDS.has(written) || /^\d\d:/.test(written)) {
			throw new UnwritableError(
				`RailOS would not read "${written}" as a location`,
			);
		}
		return written;
	}

	/** why: a lone time has no label in the file, so RailOS takes each in turn as leaving the last stop or reaching the next. */
	loneTimeRead(): "arrival" | "departure" {
		return this.standing ? "departure" : "arrival";
	}

	stopTimes({ arrive, depart, location }: ActionOf<"stop">): string[] {
		if (arrive !== undefined && depart !== undefined) {
			return [this.clock(arrive), this.clock(depart)];
		}
		const time = arrive ?? depart;
		if (time === undefined) throw new UnwritableError("it has no time");
		const booked = arrive === undefined ? "departure" : "arrival";
		// why: our own timetables use the same label for every lone time after the first location, so only an unusual one is worth a word.
		const usual = this.seenLocation ? "arrival" : "departure";
		const read = this.loneTimeRead();
		const written = this.clock(time);
		if (booked !== usual && booked !== read) {
			this.note(
				`the only time at "${location}" is ${written}, booked as its ${booked}, but RailOS will read it as its ${read}.`,
			);
		}
		return [written];
	}

	/** why: RailOS refuses the file for a longer dwell than its default on a departure. */
	dwell(stop: ActionOf<"stop">): string[] {
		const { minDwellSeconds: seconds, location } = stop;
		if (seconds === undefined) return [];
		const leaving = isLoneTime(stop) && this.loneTimeRead() === "departure";
		if (leaving && seconds > DWELL.least) {
			this.note(
				`the minimum dwell ${seconds} at "${location}" was left out; RailOS only allows one on an arrival.`,
			);
			return [];
		}
		return [this.whole(seconds, DWELL, "minimum dwell")];
	}

	/** why: RailOS refuses the file for a warning on either of these. */
	private warningPrefix({ kind, warning }: Action): string {
		if (!warning) return "";
		if (kind !== "finishRemainHere" && kind !== "finishJoin") return "W";
		this.note("the warning on its finish was left out; RailOS allows none.");
		return "";
	}

	action(action: Action): string {
		const time = "time" in action ? [this.clock(action.time)] : [];
		const fields = [...time, ...writeFields(action.kind, action, this)];
		if (action.kind === "stop" || action.kind === "pass") {
			this.seenLocation = true;
			this.standing = isLoneTime(action) && !this.standing;
		}
		return `${this.warningPrefix(action)}${fields.join(";")}`;
	}
}

const isLoneTime = (action: Action): boolean =>
	action.kind === "stop" &&
	(action.arrive === undefined || action.depart === undefined);

/** why: what only a train on the move can do next, by RailOS's own order of events. */
const needsMoving = (action: Action): boolean =>
	action.kind === "pass" ||
	action.kind === "finishExit" ||
	(action.kind === "stop" && !isLoneTime(action));

/** why: RailOS looks at the track a new train starts on. The timetable alone shows the same, since a train already at its first stop can only leave it. */
function startsStanding({ actions, train }: Service): boolean {
	const [start, first, second] = actions;
	if (start?.kind !== "startNew" || !first) return true;
	if ((train?.startSpeedKmh ?? 0) > 0 || needsMoving(first)) return false;
	if (first.kind !== "stop" || !second) return true;
	return (
		needsMoving(second) ||
		(second.kind === "stop" && second.location !== first.location)
	);
}

const wholeMinute = (time: SimTime): SimTime => Math.floor(time / 60) * 60;

const cellPair = ({ rear, front }: { rear: Cell; front: Cell }): string =>
	`${elementId(rear)} ${elementId(front)}`;

type FieldWriters = {
	[K in Action["kind"]]: (action: ActionOf<K>, w: ServiceWriter) => string[];
};

/** why: RailOS needs both shares or neither, so a missing one is written as the half it stands for. */
function splitFields(
	{ newRef, massPercent, powerPercent }: ActionOf<"frontSplit" | "rearSplit">,
	w: ServiceWriter,
): string[] {
	const ref = w.ref(newRef);
	if (massPercent === undefined && powerPercent === undefined) return [ref];
	const mass = w.whole(massPercent ?? 50, MASS_SHARE, "mass share");
	const power = w.whole(powerPercent ?? 50, POWER_SHARE, "power share");
	return [ref, `${mass}-${power}`];
}

function stopFields(stop: ActionOf<"stop">, w: ServiceWriter): string[] {
	const location = w.location(stop.location);
	return [...w.stopTimes(stop), location, ...w.dwell(stop)];
}

function exitIds(exits: Cell[], w: ServiceWriter): string {
	const ids = new Set(exits.map(elementId));
	if (ids.size === 0) throw new UnwritableError("it names no exit");
	if (ids.size < exits.length) w.note("an exit listed twice was written once.");
	return [...ids].join(" ");
}

/** why: a record over every kind, so a new kind does not compile until it is given its .ttb form. */
const FIELD_WRITERS: FieldWriters = {
	startNew: (a) => ["Snt", cellPair(a), ...(a.signallerControl ? ["S"] : [])],
	startNewShuttle: (a, w) => ["Snt-sh", cellPair(a), w.ref(a.otherRef)],
	startFromSplit: (a, w) => ["Sfs", w.ref(a.fromRef)],
	startNewService: (a, w) => ["Sns", w.ref(a.fromRef)],
	startShuttle: (a, w) => ["Sns-sh", w.ref(a.otherRef), w.ref(a.fromRef)],
	startFromShuttle: (a, w) => ["Sns-fsh", w.ref(a.fromRef)],
	stop: stopFields,
	pass: (a, w) => ["pas", w.location(a.location)],
	changeDirection: () => ["cdt"],
	frontSplit: (a, w) => ["fsp", ...splitFields(a, w)],
	rearSplit: (a, w) => ["rsp", ...splitFields(a, w)],
	joinedBy: (a, w) => ["jbo", w.ref(a.otherRef)],
	changeDescription: (a, w) => [
		"dsc",
		w.text(a.description, "new description", MAX_DESCRIPTION_LENGTH),
	],
	changeMaxSpeed: (a, w) => [
		"cms",
		w.whole(a.maxSpeedKmh, SPEED, "new maximum speed"),
	],
	finishNewService: (a, w) => ["Fns", w.ref(a.nextRef)],
	finishJoin: (a, w) => ["Fjo", w.ref(a.otherRef)],
	finishToShuttle: (a, w) => ["F-nshs", w.ref(a.nextRef)],
	finishRemainHere: () => ["Frh"],
	finishExit: (a, w) => ["Fer", exitIds(a.exits, w)],
	finishShuttleRemainHere: (a, w) => ["Frh-sh", w.ref(a.otherRef)],
	finishShuttleNewService: (a, w) => [
		"Fns-sh",
		w.ref(a.otherRef),
		w.ref(a.nextRef),
	],
};

function writeFields<K extends Action["kind"]>(
	kind: K,
	action: ActionOf<K>,
	w: ServiceWriter,
): string[] {
	return FIELD_WRITERS[kind](action, w);
}

/** why: RailOS refuses a file with a half-written service in it. */
function assertComplete({ actions, train }: Service): void {
	const [first, ...rest] = actions;
	if (!first || !isStartAction(first)) {
		throw new UnwritableError("it does not begin with a start");
	}
	if (createsTrain(first) && !train) {
		throw new UnwritableError("it starts a new train but has no train type");
	}
	if (startsUnderSignaller(first)) return;
	const last = rest.pop();
	if (!last || !isFinishAction(last)) {
		throw new UnwritableError("it does not end with a finish");
	}
	if (rest.some((a) => isStartAction(a) || isFinishAction(a))) {
		throw new UnwritableError("it starts or finishes more than once");
	}
}

const startsUnderSignaller = (action: Action): boolean =>
	action.kind === "startNew" && action.signallerControl === true;

function trainFigures(spec: TrainSpec, w: ServiceWriter): string[] {
	const mass = w.whole(spec.massTonnes, MASS, "mass");
	const brakeLimits = { least: Number(mass) / 100, most: Number(mass) };
	return [
		w.whole(spec.startSpeedKmh, START_SPEED, "starting speed"),
		w.whole(spec.maxSpeedKmh, SPEED, "maximum speed"),
		mass,
		w.number(spec.brakeForceTonnes, brakeLimits, "brake force"),
		w.whole(spec.powerKw, POWER, "power"),
		...(spec.signallerSpeedKmh === undefined
			? []
			: [w.whole(spec.signallerSpeedKmh, SPEED, "signaller speed")]),
	];
}

function writeDescription(
	{ ref, description }: Service,
	needed: boolean,
	w: ServiceWriter,
): string[] {
	if (description && plainText(description) !== "") {
		return [w.text(description, "description", MAX_DESCRIPTION_LENGTH)];
	}
	if (description) w.note("the description could not be written.");
	if (!needed) return [];
	w.note("RailOS needs a description, so the service reference was used.");
	return [ref];
}

function writeHeader(service: Service, w: ServiceWriter): string {
	const { ref, train, actions } = service;
	const startsTrain = actions.slice(0, 1).some(createsTrain);
	if (train && !startsTrain) {
		w.note(
			"the train type was left out; RailOS only allows one on a new train.",
		);
	}
	return [
		w.ref(ref),
		...writeDescription(service, startsTrain, w),
		...(train && startsTrain ? trainFigures(train, w) : []),
	].join(";");
}

function writeActions(actions: Action[], w: ServiceWriter): string[] {
	const [first] = actions;
	if (first && startsUnderSignaller(first)) {
		if (actions.length > 1) {
			w.note(
				"everything after its start was left out; RailOS gives a train that starts under signaller control no timetable.",
			);
		}
		// why: with nothing after it, RailOS looks for the start at a fixed place in the line, and the W moves it.
		if (first.warning) w.note("the warning on its start was left out.");
		return [w.action({ ...first, warning: false })];
	}
	const written: string[] = [];
	for (const [index, action] of actions.entries()) {
		try {
			written.push(w.action(action));
		} catch (error) {
			const optional = !isStartAction(action) && !isFinishAction(action);
			if (!(error instanceof UnwritableError && optional)) throw error;
			w.note(
				`action ${index + 1} (${action.kind}) was left out: ${error.message}.`,
			);
		}
	}
	return written;
}

const isWholeWithin = (value: number, { least, most }: Limits): boolean =>
	Number.isInteger(value) && value >= least && value <= most;

const lastTimeOf = (action: Action): SimTime =>
	Math.max(
		actionTime(action) ?? 0,
		action.kind === "stop" ? (action.depart ?? 0) : 0,
	);

function fitsRailos(repeat: Repeat, { ref, actions }: Service): boolean {
	const { intervalMinutes, headcodeIncrement, count } = repeat;
	const lastTime = Math.max(...actions.map(lastTimeOf));
	return (
		isWholeWithin(intervalMinutes, REPEAT_MINUTES) &&
		isWholeWithin(headcodeIncrement, REPEAT_INCREMENT) &&
		isWholeWithin(count, REPEAT_COUNT) &&
		(headcodeIncrement === 0 || /\d\d$/.test(ref)) &&
		lastTime + intervalMinutes * count * 60 < END_OF_TIME
	);
}

/** why: a nearby interval or count would run different trains, so a repeat is written exactly or not at all. */
function writeRepeat(service: Service, w: ServiceWriter): string[] {
	const { repeat } = service;
	if (!repeat) return [];
	const { intervalMinutes, headcodeIncrement, count } = repeat;
	const text = `R;${intervalMinutes};${headcodeIncrement};${count}`;
	if (fitsRailos(repeat, service)) return [text];
	w.note(
		`its repeats were left out (every ${intervalMinutes} minutes, headcode up by ${headcodeIncrement}, ${count} times); RailOS does not allow those figures.`,
	);
	return [];
}

function writeService(service: Service, w: ServiceWriter): string {
	assertComplete(service);
	const entry = [
		writeHeader(service, w),
		...writeActions(service.actions, w),
		...writeRepeat(service, w),
	].join(",");
	if (entry.length > MAX_ENTRY_LENGTH) {
		throw new UnwritableError("it is too long for RailOS");
	}
	return entry;
}

function writeStartTime(startTime: SimTime, warnings: string[]): string {
	const fitted = wholeMinute(
		Math.min(END_OF_TIME - 60, Math.max(0, startTime || 0)),
	);
	const clock = formatSimTime(fitted);
	if (fitted !== startTime) {
		warnings.push(
			`The timetable's start time was written as ${clock}; RailOS uses whole minutes from 00:00 to 95:59.`,
		);
	}
	// why: RailOS ignores the rest of this entry, and its own files end the line here.
	return `${clock}\r\n`;
}

/** why: one service left out takes the other end of its links with it, and RailOS checks both ends. */
function brokenLinks(
	written: ReadonlyMap<ServiceRef, ServiceWriter>,
	omitted: ReadonlySet<ServiceRef>,
): string[] {
	return [...written].flatMap(([ref, { links }]) =>
		[...links]
			.filter((link) => omitted.has(link) && !written.has(link))
			.map(
				(link) =>
					`Service "${ref}" refers to "${link}", which was left out, so RailOS will refuse the file until that is corrected.`,
			),
	);
}

/** why: the title is not in the text, because RailOS names a timetable after its file; encode the text with `encodeRailosText`. */
export function writeRailosTimetable(
	timetable: Pick<Timetable, "startTime" | "services">,
): RailosTimetableText {
	const warnings: string[] = [];
	const entries = [writeStartTime(timetable.startTime, warnings)];
	const written = new Map<ServiceRef, ServiceWriter>();
	const omitted = new Set<ServiceRef>();
	for (const service of timetable.services) {
		const name = `Service "${service.ref}"`;
		const w = new ServiceWriter(startsStanding(service));
		try {
			entries.push(writeService(service, w));
			warnings.push(...w.allNotes().map((note) => `${name}: ${note}`));
			if (written.has(service.ref)) {
				warnings.push(
					`${name}: another service has the same reference, so links to it are unclear.`,
				);
			}
			written.set(service.ref, w);
		} catch (error) {
			if (!(error instanceof UnwritableError)) throw error;
			omitted.add(service.ref);
			warnings.push(`${name} was left out: ${error.message}.`);
		}
	}
	warnings.push(...brokenLinks(written, omitted));
	if (written.size === 0) {
		warnings.push(
			"The file has no services, and RailOS needs at least one to open it.",
		);
	}
	return { text: entries.map((entry) => `${entry}\0`).join(""), warnings };
}
