import type { Map_ } from "../map/map";
import { isRailwayComplete, linkIndexForOffset } from "../map/map-connectivity";
import { getLocationNames, trackAtCell, trackLocation } from "./locations";
import { repeatsAlike } from "./repeats";
import { formatSimTime, type SimTime } from "./time";
import {
	type Action,
	type ActionOf,
	actionTime,
	type Cell,
	createsTrain,
	FINISH_KINDS,
	isFinishAction,
	isStartAction,
	MAX_SERVICE_REF_LENGTH,
	type Repeat,
	type Service,
	type ServiceRef,
	START_KINDS,
	type Timetable,
} from "./types";

/**
 * why: `code` is the stable identity the editor and the tests key on.
 * `message` is prose and may be reworded.
 */
export interface TimetableIssue {
	severity: "error" | "warning";
	code: string;
	message: string;
	serviceRef?: ServiceRef;
	actionIndex?: number;
}

class IssueList {
	readonly issues: TimetableIssue[] = [];

	error(
		code: string,
		message: string,
		where: { serviceRef?: ServiceRef; actionIndex?: number } = {},
	): void {
		this.issues.push({ severity: "error", code, message, ...where });
	}

	warn(
		code: string,
		message: string,
		where: { serviceRef?: ServiceRef; actionIndex?: number } = {},
	): void {
		this.issues.push({ severity: "warning", code, message, ...where });
	}
}

interface Reference {
	serviceRef: ServiceRef;
	actionIndex: number;
	kind: Action["kind"];
	target: ServiceRef;
	time: SimTime | null;
}

/** why: rejecting an unknown version is this function's job, so the input is not yet pinned to version 1. */
export type TimetableStructureInput = Omit<Timetable, "version"> & {
	readonly version: number;
};

/**
 * why: judged from the timetable alone, so the editor can run it on every
 * keystroke and a test can exercise every rule without a map fixture.
 */
export function validateTimetableStructure(
	tt: TimetableStructureInput,
): TimetableIssue[] {
	const out = new IssueList();

	if (tt.version !== 1) {
		out.error(
			"unsupported-version",
			`Unsupported timetable version ${String(tt.version)} (expected 1).`,
		);
	}
	if (!Number.isFinite(tt.startTime) || tt.startTime < 0) {
		out.error(
			"invalid-start-time",
			"The timetable's start time is not a time.",
		);
	}
	if (tt.services.length === 0) {
		out.warn("no-services", "The timetable has no services.");
	}

	const seenRefs = new Set<ServiceRef>();
	for (const service of tt.services) {
		if (seenRefs.has(service.ref)) {
			out.error(
				"duplicate-ref",
				`More than one service is called "${service.ref}".`,
				{ serviceRef: service.ref },
			);
		}
		seenRefs.add(service.ref);
		validateService(tt, service, out);
	}

	validateCrossReferences(tt, out);
	validateShuttles(tt, out);
	return out.issues;
}

function validateService(
	tt: TimetableStructureInput,
	service: Service,
	out: IssueList,
): void {
	validateRef(service.ref, out);
	if (service.repeat) validateRepeat(service.ref, service.repeat, out);
	if (!validateShape(service, out)) return;
	validateTrainPresence(service, out);
	validateTimes(tt, service, out);
	checkJoinIsReached(service, out);
}

function validateRef(ref: ServiceRef, out: IssueList): void {
	if (ref.trim() === "") {
		out.error("empty-ref", "A service has no headcode.", { serviceRef: ref });
	} else if (ref.length > MAX_SERVICE_REF_LENGTH) {
		out.error(
			"ref-too-long",
			`"${ref}" is longer than ${MAX_SERVICE_REF_LENGTH} characters.`,
			{ serviceRef: ref },
		);
	}
}

function validateRepeat(ref: ServiceRef, repeat: Repeat, out: IssueList): void {
	const { intervalMinutes, count, headcodeIncrement } = repeat;
	if (!(intervalMinutes > 0)) {
		out.error(
			"repeat-interval",
			"A repeat must have an interval of at least one minute.",
			{ serviceRef: ref },
		);
	}
	if (!(count >= 1)) {
		out.error("repeat-count", "A repeat must run at least once more.", {
			serviceRef: ref,
		});
	}
	if (!Number.isInteger(headcodeIncrement) || headcodeIncrement < 0) {
		out.error(
			"repeat-increment",
			"A repeat's headcode increment must be zero or a positive whole number.",
			{ serviceRef: ref },
		);
	}
	// why: RailOS numbers each repeat from the headcode's numeric tail, so that tail has to be digits.
	if (headcodeIncrement > 0 && !/\d\d$/.test(ref)) {
		out.error(
			"repeat-headcode",
			`"${ref}" must end in two digits for its repeats to be numbered.`,
			{ serviceRef: ref },
		);
	}
}

/** why: false when the service has no actions, so the checks after this have nothing to read. */
function validateShape(service: Service, out: IssueList): boolean {
	const { ref, actions } = service;
	const at = (actionIndex: number) => ({ serviceRef: ref, actionIndex });
	const first = actions[0];
	const last = actions[actions.length - 1];
	if (!first || !last) {
		out.error("no-actions", `"${ref}" does nothing.`, { serviceRef: ref });
		return false;
	}

	if (!isStartAction(first)) {
		out.error(
			"no-start",
			`"${ref}" must begin with a start action (${START_KINDS.join(", ")}).`,
			at(0),
		);
	}
	const lastIndex = actions.length - 1;
	if (!isFinishAction(last)) {
		out.error(
			"no-finish",
			`"${ref}" must end with a finish action (${FINISH_KINDS.join(", ")}).`,
			at(lastIndex),
		);
	}

	actions.forEach((action, i) => {
		if (i > 0 && isStartAction(action)) {
			out.error(
				"start-not-first",
				`"${action.kind}" can only be a service's first action.`,
				at(i),
			);
		}
		if (i < lastIndex && isFinishAction(action)) {
			out.error(
				"action-after-finish",
				`"${ref}" carries on after it finishes.`,
				at(i),
			);
		}
	});
	return true;
}

function validateTrainPresence(service: Service, out: IssueList): void {
	const { ref } = service;
	const first = service.actions[0];
	const startCreatesTrain =
		first !== undefined && isStartAction(first) && createsTrain(first);
	if (startCreatesTrain && !service.train) {
		out.error(
			"missing-train",
			`"${ref}" puts a new train on the railway, so it needs a train type.`,
			{ serviceRef: ref },
		);
	}
	// why: a train that is ignored cannot be wrong, so its figures are checked only where they are used.
	if (startCreatesTrain) validateTrainSpec(service, out);
	else if (service.train) {
		// why: RailOS ignores a spec on a follow-on, because the train already exists; warn instead of dropping it.
		out.warn(
			"unused-train",
			`"${ref}" takes over an existing train, so its train type is ignored.`,
			{ serviceRef: ref },
		);
	}
}

function validateTrainSpec(service: Service, out: IssueList): void {
	const spec = service.train;
	if (!spec) return;
	const where = { serviceRef: service.ref };
	const positive: [keyof typeof spec, string][] = [
		["maxSpeedKmh", "maximum speed"],
		["massTonnes", "mass"],
		["brakeForceTonnes", "brake force"],
	];
	for (const [field, label] of positive) {
		const value = spec[field];
		if (typeof value !== "number" || !(value > 0)) {
			out.error("train-spec", `A train's ${label} must be above zero.`, where);
		}
	}
	// why: RailOS allows no power, for stock that waits for another train to take it away.
	if (typeof spec.powerKw !== "number" || !(spec.powerKw >= 0)) {
		out.error("train-spec", "A train's power cannot be negative.", where);
	}
	if (typeof spec.startSpeedKmh !== "number" || spec.startSpeedKmh < 0) {
		out.error(
			"train-spec",
			"A train's starting speed cannot be negative.",
			where,
		);
	}
	if (
		typeof spec.maxSpeedKmh === "number" &&
		typeof spec.startSpeedKmh === "number" &&
		spec.startSpeedKmh > spec.maxSpeedKmh
	) {
		out.error(
			"train-spec",
			"A train cannot start above its own maximum speed.",
			where,
		);
	}
	if (spec.signallerSpeedKmh !== undefined && !(spec.signallerSpeedKmh > 0)) {
		out.error(
			"train-spec",
			"A signaller speed limit must be above zero.",
			where,
		);
	}
}

/**
 * why: a stop with one time is RailOS `HH:MM;Location` — a departure at the
 * first location, an arrival later — so the order check compares like with like.
 */
function validateTimes(
	tt: TimetableStructureInput,
	service: Service,
	out: IssueList,
): void {
	const ref = service.ref;
	const first = service.actions[0];

	if (
		first &&
		isStartAction(first) &&
		createsTrain(first) &&
		first.time < tt.startTime
	) {
		out.error(
			"start-before-timetable",
			`"${ref}" starts at ${formatSimTime(first.time)}, before the timetable does (${formatSimTime(tt.startTime)}).`,
			{ serviceRef: ref, actionIndex: 0 },
		);
	}

	let previous: SimTime | null = null;
	let seenLocation = false;

	service.actions.forEach((action, i) => {
		const where = { serviceRef: ref, actionIndex: i };

		if (action.warning && !allowsWarning(action)) {
			out.error(
				"warning-not-allowed",
				action.kind === "finishJoin"
					? "A join cannot be marked as a warning on its finish. Mark the other service's join instead."
					: "A train that stays where it is cannot be marked as a warning.",
				where,
			);
		}

		if (action.kind === "stop") {
			const timed = action.arrive !== undefined || action.depart !== undefined;
			previous = checkStop(out, ref, i, action, previous, seenLocation);
			if (timed) seenLocation = true;
			return;
		}

		if (action.kind === "pass") seenLocation = true;

		if (action.kind === "frontSplit" || action.kind === "rearSplit") {
			checkSplitShares(out, action, where);
		}

		const time = actionTime(action);
		if (time === null) return;
		if (!Number.isFinite(time) || time < 0) {
			out.error("invalid-time", "That is not a time.", where);
			return;
		}
		previous = checkOrder(out, ref, i, previous, time);
	});
}

/**
 * why: RailOS joins trains only at a named place, which it takes from the last
 * arrival or start, so whatever happens on the spot in between is passed over.
 */
function reachesJoinBy({ actions }: Service): Action | null {
	if (actions.at(-1)?.kind !== "finishJoin") return null;
	const places = actions.filter(
		(a) => a.kind === "stop" || a.kind === "pass" || isStartAction(a),
	);
	return places.at(-1) ?? null;
}

function reportJoinNeedsStop(service: Service, out: IssueList): void {
	out.error(
		"join-needs-stop",
		`"${service.ref}" must stop at a named place, or start at rest there, before it can join another train.`,
		{ serviceRef: service.ref, actionIndex: service.actions.length - 1 },
	);
}

/** why: where a train starts needs the map, so that half is checked against it. */
function checkJoinIsReached(service: Service, out: IssueList): void {
	const by = reachesJoinBy(service);
	const startsMoving =
		by?.kind === "startNew" && (service.train?.startSpeedKmh ?? 0) > 0;
	if (by?.kind === "pass" || startsMoving) reportJoinNeedsStop(service, out);
}

/** why: as in RailOS, a train with its rear on an exit is still coming in, so it is not standing anywhere. */
function checkJoinStartsAtPlace(
	map: Map_,
	service: Service,
	out: IssueList,
): void {
	const by = reachesJoinBy(service);
	if (by?.kind !== "startNew" || (service.train?.startSpeedKmh ?? 0) > 0) {
		return;
	}
	const rear = trackAtCell(map, by.rear);
	const front = trackAtCell(map, by.front);
	if (!rear || !front) return; // why: already reported as a start with no track.
	const named = trackLocation(rear) ?? trackLocation(front);
	if (named === null || rear.data.kind === "exit") {
		reportJoinNeedsStop(service, out);
	}
}

/** why: RailOS refuses a `W` on `Frh` and `Fjo`; a join warns on the `jbo` end. */
export function allowsWarning({ kind }: Action): boolean {
	return kind !== "finishJoin" && kind !== "finishRemainHere";
}

const isWithin = (value: number, least: number, most: number): boolean =>
	value >= least && value <= most;

/** why: the limits RailOS sets. Each portion must have some mass, but either may be hauled or left without power. */
function checkSplitShares(
	out: IssueList,
	{ massPercent = 50, powerPercent = 50 }: ActionOf<"frontSplit" | "rearSplit">,
	where: { serviceRef: ServiceRef; actionIndex: number },
): void {
	if (!isWithin(massPercent, 1, 99)) {
		out.error(
			"split-shares",
			"The new train must take between 1 and 99% of the mass.",
			where,
		);
	}
	if (!isWithin(powerPercent, 0, 100)) {
		out.error(
			"split-shares",
			"The new train must take between 0 and 100% of the power.",
			where,
		);
	}
}

function checkStop(
	out: IssueList,
	ref: ServiceRef,
	actionIndex: number,
	stop: ActionOf<"stop">,
	previous: SimTime | null,
	seenLocation: boolean,
): SimTime | null {
	const { arrive, depart } = stop;
	const where = { serviceRef: ref, actionIndex };
	if (arrive !== undefined && depart !== undefined && depart < arrive) {
		out.error(
			"depart-before-arrive",
			`"${ref}" leaves ${stop.location} at ${formatSimTime(depart)}, before it arrives at ${formatSimTime(arrive)}.`,
			where,
		);
	}
	const span = stopSpan(arrive, depart, seenLocation);
	if (span === null) {
		out.error("stop-without-time", "A stop needs a time.", where);
		return previous;
	}
	if (stop.minDwellSeconds !== undefined && !(stop.minDwellSeconds >= 0)) {
		out.error("invalid-dwell", "A minimum dwell cannot be negative.", where);
	}
	let carried = previous;
	if (span.arrive !== undefined) {
		carried = checkOrder(out, ref, actionIndex, carried, span.arrive);
	}
	return checkOrder(out, ref, actionIndex, carried, span.depart);
}

/** why: a lone time at the first location is a departure; anywhere later it is an arrival. */
function stopSpan(
	arrive: SimTime | undefined,
	depart: SimTime | undefined,
	seenLocation: boolean,
): { arrive: SimTime | undefined; depart: SimTime } | null {
	if (arrive !== undefined && depart !== undefined) {
		return { arrive, depart };
	}
	if (arrive !== undefined) return { arrive, depart: arrive };
	if (depart !== undefined) {
		return { arrive: seenLocation ? depart : undefined, depart };
	}
	return null;
}

/** why: the later time is carried forward, so one backwards booking does not flag every stop after it. */
function checkOrder(
	out: IssueList,
	ref: ServiceRef,
	actionIndex: number,
	previous: SimTime | null,
	time: SimTime,
): SimTime {
	if (previous !== null && time < previous) {
		out.error(
			"time-goes-backwards",
			`"${ref}" is booked at ${formatSimTime(time)} after ${formatSimTime(previous)}.`,
			{ serviceRef: ref, actionIndex },
		);
		return previous;
	}
	return time;
}

function indexServicesByRef(
	tt: TimetableStructureInput,
): Map<ServiceRef, Service> {
	const byRef = new Map<ServiceRef, Service>();
	for (const service of tt.services) {
		if (!byRef.has(service.ref)) byRef.set(service.ref, service);
	}
	return byRef;
}

function collectCrossReferences(tt: TimetableStructureInput) {
	const splitsOut: Reference[] = [];
	const splitsIn: Reference[] = [];
	const handoversOut: Reference[] = [];
	const handoversIn: Reference[] = [];
	const joinsOut: Reference[] = [];
	const joinsIn: Reference[] = [];

	for (const service of tt.services) {
		service.actions.forEach((action, i) => {
			const base = {
				serviceRef: service.ref,
				actionIndex: i,
				kind: action.kind,
				time: actionTime(action),
			};
			switch (action.kind) {
				case "frontSplit":
				case "rearSplit":
					splitsOut.push({ ...base, target: action.newRef });
					break;
				case "startFromSplit":
					splitsIn.push({ ...base, target: action.fromRef });
					break;
				case "finishNewService":
					handoversOut.push({ ...base, target: action.nextRef });
					break;
				case "startNewService":
					handoversIn.push({ ...base, target: action.fromRef });
					break;
				case "finishJoin":
					joinsOut.push({ ...base, target: action.otherRef });
					break;
				case "joinedBy":
					joinsIn.push({ ...base, target: action.otherRef });
					break;
				default:
					break;
			}
		});
	}
	return { splitsOut, splitsIn, handoversOut, handoversIn, joinsOut, joinsIn };
}

function validateReferenceTargets(
	references: Reference[],
	byRef: Map<ServiceRef, Service>,
	out: IssueList,
): void {
	for (const reference of references) {
		if (!byRef.has(reference.target)) {
			out.error(
				"unknown-service-ref",
				`"${reference.serviceRef}" refers to "${reference.target}", which is not in this timetable.`,
				{
					serviceRef: reference.serviceRef,
					actionIndex: reference.actionIndex,
				},
			);
		}
		if (reference.target === reference.serviceRef) {
			out.error(
				"self-reference",
				`"${reference.serviceRef}" refers to itself.`,
				{
					serviceRef: reference.serviceRef,
					actionIndex: reference.actionIndex,
				},
			);
		}
	}
}

/**
 * why: RailOS pairs each link from both ends — a split and its portion, a
 * finish and its successor, a join and a `joinedBy` — and both ends must name
 * each other at the same time. A one-sided link is the mistake.
 */
function validateCrossReferences(
	tt: TimetableStructureInput,
	out: IssueList,
): void {
	const byRef = indexServicesByRef(tt);
	const refs = collectCrossReferences(tt);

	// why: unknown names are reported once here, so pairing only matches services that exist.
	validateReferenceTargets(
		[
			...refs.splitsOut,
			...refs.splitsIn,
			...refs.handoversOut,
			...refs.handoversIn,
			...refs.joinsOut,
			...refs.joinsIn,
		],
		byRef,
		out,
	);

	pairUp(out, byRef, refs.splitsOut, refs.splitsIn, {
		outName: "split",
		inName: "start from a split",
	});
	pairUp(out, byRef, refs.handoversOut, refs.handoversIn, {
		outName: "hand-over",
		inName: "take-over",
	});
	pairUp(out, byRef, refs.joinsOut, refs.joinsIn, {
		outName: "join",
		inName: "wait to be joined",
	});
}

const SHUTTLE_STARTS = new Set<Action["kind"]>([
	"startNewShuttle",
	"startShuttle",
]);
const SHUTTLE_FINISHES = new Set<Action["kind"]>([
	"finishShuttleRemainHere",
	"finishShuttleNewService",
]);

/** why: RailOS allows this many seconds of slack on a shuttle's repeat times. */
const SHUTTLE_REPEAT_SLACK_SECONDS = 10;

function lookupShuttleRef(
	byRef: Map<ServiceRef, Service>,
	ownerRef: ServiceRef,
	targetRef: ServiceRef,
	where: { serviceRef: ServiceRef; actionIndex: number },
	out: IssueList,
): Service | null {
	const target = byRef.get(targetRef);
	if (!target) {
		out.error(
			"unknown-service-ref",
			`"${ownerRef}" refers to "${targetRef}", which is not in this timetable.`,
			where,
		);
		return null;
	}
	if (targetRef === ownerRef) {
		out.error("self-reference", `"${ownerRef}" refers to itself.`, where);
		return null;
	}
	return target;
}

function validateShuttleRepeatRules(service: Service, out: IssueList): void {
	const start = service.actions[0];
	const finish = service.actions[service.actions.length - 1];
	const where = { serviceRef: service.ref };
	const shuttles =
		(start !== undefined && SHUTTLE_STARTS.has(start.kind)) ||
		(finish !== undefined && SHUTTLE_FINISHES.has(finish.kind));
	if (shuttles && !service.repeat) {
		out.error(
			"shuttle-needs-repeat",
			`"${service.ref}" is a shuttle, so it needs a repeat.`,
			where,
		);
	}
	if (shuttles && service.repeat && service.repeat.count < 1) {
		out.error(
			"shuttle-needs-repeat",
			`"${service.ref}" must run at least one repeat.`,
			where,
		);
	}
	const linksWithoutRepeating =
		start?.kind === "startFromShuttle" || finish?.kind === "finishToShuttle";
	if (linksWithoutRepeating && service.repeat) {
		out.error(
			"shuttle-no-repeat",
			`"${service.ref}" links a shuttle without itself repeating, so it cannot have a repeat.`,
			where,
		);
	}
	if (
		start?.kind === "startNewShuttle" &&
		service.train &&
		service.train.startSpeedKmh !== 0
	) {
		out.error(
			"shuttle-start-speed",
			`"${service.ref}" starts a shuttle, so it must start from rest.`,
			where,
		);
	}
}

function validateShuttlePairTiming(
	service: Service,
	other: Service,
	startTime: number,
	finishTime: number,
	where: { serviceRef: ServiceRef; actionIndex: number },
	out: IssueList,
): void {
	if (!service.repeat || !other.repeat) return;
	if (!repeatsAlike(service, other)) {
		out.error(
			"shuttle-repeat-mismatch",
			`"${service.ref}" and "${other.ref}" must repeat on the same interval, increment and count.`,
			where,
		);
	}
	const expected = startTime + service.repeat.intervalMinutes * 60;
	if (Math.abs(expected - finishTime) > SHUTTLE_REPEAT_SLACK_SECONDS) {
		out.error(
			"shuttle-time",
			`"${other.ref}" should finish its first shuttle leg at ${formatSimTime(expected)}.`,
			{ serviceRef: other.ref, actionIndex: other.actions.length - 1 },
		);
	}
}

function validateShuttleFeeder(
	serviceRef: ServiceRef,
	fromRef: ServiceRef,
	byRef: Map<ServiceRef, Service>,
	where: { serviceRef: ServiceRef; actionIndex: number },
	out: IssueList,
): void {
	const feeder = lookupShuttleRef(byRef, serviceRef, fromRef, where, out);
	if (
		feeder &&
		!feeder.actions.some(
			(a) => a.kind === "finishToShuttle" && a.nextRef === serviceRef,
		)
	) {
		out.error(
			"unmatched-reference",
			`"${serviceRef}" expects to start a shuttle from "${fromRef}", but "${fromRef}" does not hand over to it.`,
			where,
		);
	}
}

function validateShuttleStart(
	service: Service,
	byRef: Map<ServiceRef, Service>,
	claimedFinishes: Set<ServiceRef>,
	out: IssueList,
): void {
	const start = service.actions[0];
	if (start?.kind !== "startNewShuttle" && start?.kind !== "startShuttle") {
		return;
	}
	const where = { serviceRef: service.ref, actionIndex: 0 };
	if (start.kind === "startShuttle") {
		validateShuttleFeeder(service.ref, start.fromRef, byRef, where, out);
	}

	const other = byRef.get(start.otherRef);
	if (!other) {
		out.error(
			"unknown-service-ref",
			`"${service.ref}" refers to "${start.otherRef}", which is not in this timetable.`,
			where,
		);
		return;
	}
	claimedFinishes.add(other.ref);
	const finish = other.actions[other.actions.length - 1];
	const matches =
		(finish?.kind === "finishShuttleRemainHere" ||
			finish?.kind === "finishShuttleNewService") &&
		finish.otherRef === service.ref;
	if (!matches) {
		out.error(
			"unmatched-reference",
			`"${service.ref}" alternates with "${other.ref}", but "${other.ref}" does not shuttle back to it.`,
			where,
		);
		return;
	}
	validateShuttlePairTiming(
		service,
		other,
		start.time,
		finish.time,
		where,
		out,
	);
	const linked = shuttleFinish(byRef, service);
	if (!linked || linked.otherRef !== service.ref) {
		out.error(
			"shuttle-integrity",
			`"${service.ref}" never shuttles back to its own start.`,
			where,
		);
	}
}

function validateUnclaimedShuttleFinish(
	service: Service,
	byRef: Map<ServiceRef, Service>,
	claimedFinishes: Set<ServiceRef>,
	out: IssueList,
): void {
	const finish = service.actions[service.actions.length - 1];
	const isShuttleFinish =
		finish?.kind === "finishShuttleRemainHere" ||
		finish?.kind === "finishShuttleNewService";
	if (!isShuttleFinish || claimedFinishes.has(service.ref)) return;

	const where = {
		serviceRef: service.ref,
		actionIndex: service.actions.length - 1,
	};
	if (!byRef.has(finish.otherRef)) {
		out.error(
			"unknown-service-ref",
			`"${service.ref}" refers to "${finish.otherRef}", which is not in this timetable.`,
			where,
		);
	} else {
		out.error(
			"unmatched-reference",
			`"${service.ref}" shuttles back to "${finish.otherRef}", but that service does not alternate with it.`,
			where,
		);
	}
}

function validateStartFromShuttle(
	service: Service,
	byRef: Map<ServiceRef, Service>,
	out: IssueList,
): void {
	const start = service.actions[0];
	if (start?.kind !== "startFromShuttle") return;
	const where = { serviceRef: service.ref, actionIndex: 0 };
	const shuttle = lookupShuttleRef(
		byRef,
		service.ref,
		start.fromRef,
		where,
		out,
	);
	if (!shuttle) return;
	const shuttleFinishAction = shuttle.actions[shuttle.actions.length - 1];
	if (
		shuttleFinishAction?.kind !== "finishShuttleNewService" ||
		shuttleFinishAction.nextRef !== service.ref
	) {
		out.error(
			"unmatched-reference",
			`"${service.ref}" expects to take over from shuttle "${start.fromRef}", but "${start.fromRef}" does not form it.`,
			where,
		);
	}
}

function validateFinishToShuttleActions(
	service: Service,
	byRef: Map<ServiceRef, Service>,
	out: IssueList,
): void {
	service.actions.forEach((action, i) => {
		if (action.kind !== "finishToShuttle") return;
		const where = { serviceRef: service.ref, actionIndex: i };
		const shuttle = lookupShuttleRef(
			byRef,
			service.ref,
			action.nextRef,
			where,
			out,
		);
		if (!shuttle) return;
		const shuttleStart = shuttle.actions[0];
		if (
			shuttleStart?.kind !== "startShuttle" ||
			shuttleStart.fromRef !== service.ref
		) {
			out.error(
				"unmatched-reference",
				`"${service.ref}" hands over to shuttle "${action.nextRef}", but that shuttle does not start from it.`,
				where,
			);
			return;
		}
		if (shuttleStart.time !== action.time) {
			out.error(
				"shuttle-time",
				`"${action.nextRef}" should start when "${service.ref}" hands it over, at ${formatSimTime(action.time)}.`,
				where,
			);
		}
	});
}

function validateShuttleTail(
	service: Service,
	byRef: Map<ServiceRef, Service>,
	out: IssueList,
): void {
	const finish = service.actions[service.actions.length - 1];
	if (finish?.kind !== "finishShuttleNewService") return;
	const where = {
		serviceRef: service.ref,
		actionIndex: service.actions.length - 1,
	};
	const tail = lookupShuttleRef(byRef, service.ref, finish.nextRef, where, out);
	if (!tail) return;
	const tailStart = tail.actions[0];
	if (
		tailStart?.kind !== "startFromShuttle" ||
		tailStart.fromRef !== service.ref
	) {
		out.error(
			"unmatched-reference",
			`"${service.ref}" forms "${finish.nextRef}" after its last repeat, but that service does not take over from it.`,
			where,
		);
		return;
	}
	if (!service.repeat) return;
	const expected =
		finish.time + service.repeat.count * service.repeat.intervalMinutes * 60;
	if (Math.abs(tailStart.time - expected) > SHUTTLE_REPEAT_SLACK_SECONDS) {
		out.error(
			"shuttle-time",
			`"${finish.nextRef}" should start at ${formatSimTime(expected)}, when "${service.ref}" finishes its last repeat.`,
			{ serviceRef: finish.nextRef, actionIndex: 0 },
		);
	}
}

/**
 * why: a shuttle is a pair that names each other, a feeder with no repeat of
 * its own, and a tail that starts when the last repeat finishes. RailOS checks
 * those apart from ordinary cross-references.
 */
function validateShuttles(tt: TimetableStructureInput, out: IssueList): void {
	const byRef = indexServicesByRef(tt);

	for (const service of tt.services) {
		validateShuttleRepeatRules(service, out);
	}
	const claimedFinishes = new Set<ServiceRef>();
	for (const service of tt.services) {
		validateShuttleStart(service, byRef, claimedFinishes, out);
	}
	for (const service of tt.services) {
		validateUnclaimedShuttleFinish(service, byRef, claimedFinishes, out);
	}
	for (const service of tt.services) {
		validateStartFromShuttle(service, byRef, out);
		validateFinishToShuttleActions(service, byRef, out);
		validateShuttleTail(service, byRef, out);
	}
}

/** why: null when the chain leaves the shuttle or loops, so a broken link is reported rather than followed forever. */
function shuttleFinish(
	byRef: Map<ServiceRef, Service>,
	start: Service,
): ActionOf<"finishShuttleRemainHere" | "finishShuttleNewService"> | null {
	const seen = new Set<ServiceRef>();
	let current: Service | undefined = start;
	while (current && !seen.has(current.ref)) {
		seen.add(current.ref);
		const last = current.actions[current.actions.length - 1];
		if (
			last?.kind === "finishShuttleRemainHere" ||
			last?.kind === "finishShuttleNewService"
		) {
			return last;
		}
		if (last?.kind !== "finishNewService") return null;
		current = byRef.get(last.nextRef);
	}
	return null;
}

function groupByOwner(references: Reference[]): Map<ServiceRef, Reference[]> {
	const byOwner = new Map<ServiceRef, Reference[]>();
	for (const reference of references) {
		const owned = byOwner.get(reference.serviceRef);
		if (owned) owned.push(reference);
		else byOwner.set(reference.serviceRef, [reference]);
	}
	return byOwner;
}

function checkPairAgrees(
	out: IssueList,
	byRef: Map<ServiceRef, Service>,
	from: Reference,
	to: Reference,
): void {
	const where = { serviceRef: from.serviceRef, actionIndex: from.actionIndex };
	if (from.time !== null && to.time !== null && from.time !== to.time) {
		out.error(
			"reference-time-mismatch",
			`"${from.serviceRef}" is booked at ${formatSimTime(from.time)} but "${to.serviceRef}" answers at ${formatSimTime(to.time)}.`,
			where,
		);
	}
	const owner = byRef.get(from.serviceRef);
	const partner = byRef.get(to.serviceRef);
	if (owner && partner && !repeatsAlike(owner, partner)) {
		out.error(
			"repeat-mismatch",
			`"${from.serviceRef}" and "${to.serviceRef}" are linked, so they must repeat on the same interval, increment and count, or not at all.`,
			where,
		);
	}
}

/** why: a leftover is reported on the end that named it, because that is the row the user can fix. */
function pairUp(
	out: IssueList,
	byRef: Map<ServiceRef, Service>,
	outgoing: Reference[],
	incoming: Reference[],
	labels: { outName: string; inName: string },
): void {
	const unmatchedIn = new Set(incoming);
	const byOwner = groupByOwner(incoming);

	for (const from of outgoing) {
		if (!byRef.has(from.target)) continue; // why: already reported as an unknown service.
		const matches = (byOwner.get(from.target) ?? []).filter(
			(to) => to.target === from.serviceRef,
		);
		const [to] = matches;
		if (to === undefined) {
			out.error(
				"unmatched-reference",
				`"${from.serviceRef}" names "${from.target}" as its ${labels.outName}, but "${from.target}" does not ${labels.inName} from it.`,
				{ serviceRef: from.serviceRef, actionIndex: from.actionIndex },
			);
			continue;
		}
		if (matches.length > 1) {
			out.error(
				"ambiguous-reference",
				`"${from.target}" refers back to "${from.serviceRef}" more than once.`,
				{ serviceRef: from.serviceRef, actionIndex: from.actionIndex },
			);
		}
		unmatchedIn.delete(to);
		checkPairAgrees(out, byRef, from, to);
	}

	for (const to of unmatchedIn) {
		if (!byRef.has(to.target)) continue; // why: already reported as an unknown service.
		out.error(
			"unmatched-reference",
			`"${to.serviceRef}" expects to ${labels.inName} from "${to.target}", but "${to.target}" has no matching ${labels.outName}.`,
			{ serviceRef: to.serviceRef, actionIndex: to.actionIndex },
		);
	}
}

function validateActionAgainstMap(
	map: Map_,
	known: Set<string>,
	action: Action,
	where: { serviceRef: ServiceRef; actionIndex: number },
	out: IssueList,
): void {
	if (action.kind === "stop" || action.kind === "pass") {
		if (!known.has(action.location.trim())) {
			out.error(
				"unknown-location",
				`There is nowhere called "${action.location}" on this railway.`,
				where,
			);
		}
		return;
	}

	if (action.kind === "startNew" || action.kind === "startNewShuttle") {
		checkStartPosition(map, action.rear, action.front, out, where);
		return;
	}

	if (action.kind !== "finishExit") return;
	if (action.exits.length === 0) {
		out.error("no-exit", "A service leaving the map needs an exit.", where);
	}
	for (const cell of action.exits) {
		const track = trackAtCell(map, cell);
		if (!track) {
			out.error(
				"exit-not-track",
				`There is no track at (${cell.gx}, ${cell.gy}).`,
				where,
			);
		} else if (track.data.kind !== "exit") {
			out.error(
				"exit-not-exit",
				`The track at (${cell.gx}, ${cell.gy}) is not an exit.`,
				where,
			);
		}
	}
}

/**
 * why: locations, start cells, and exits are checked against the loaded
 * railway. "Joined" uses the connectivity report's reciprocal link, so the
 * timetable and the map agree.
 */
export function validateTimetableAgainstMap(
	tt: Timetable,
	map: Map_,
): TimetableIssue[] {
	const out = new IssueList();

	if (!isRailwayComplete(map)) {
		out.warn(
			"railway-incomplete",
			"The railway is not complete, so these checks may be judging a half-built map.",
		);
	}

	const known = new Set(getLocationNames(map));
	for (const service of tt.services) {
		checkJoinStartsAtPlace(map, service, out);
		service.actions.forEach((action, i) => {
			validateActionAgainstMap(
				map,
				known,
				action,
				{ serviceRef: service.ref, actionIndex: i },
				out,
			);
		});
	}

	return out.issues;
}

function checkStartTracksConnected(
	rear: Cell,
	front: Cell,
	rearTrack: NonNullable<ReturnType<typeof trackAtCell>>,
	frontTrack: NonNullable<ReturnType<typeof trackAtCell>>,
	out: IssueList,
	where: { serviceRef: ServiceRef; actionIndex: number },
): void {
	// why: neighbours are not joined — an H straight sits beside a V straight — so the start needs the reciprocal link.
	const link = linkIndexForOffset(front.gx - rear.gx, front.gy - rear.gy);
	if (link === null) {
		out.error(
			"start-not-adjacent",
			`(${rear.gx}, ${rear.gy}) and (${front.gx}, ${front.gy}) are not next to each other.`,
			where,
		);
		return;
	}
	if (!rearTrack.getLinkAt(link) || !frontTrack.getLinkAt(8 - link)) {
		out.error(
			"start-not-joined",
			`The track at (${rear.gx}, ${rear.gy}) does not join the track at (${front.gx}, ${front.gy}).`,
			where,
		);
	}
}

function checkStartPosition(
	map: Map_,
	rear: Cell,
	front: Cell,
	out: IssueList,
	where: { serviceRef: ServiceRef; actionIndex: number },
): void {
	const rearTrack = trackAtCell(map, rear);
	const frontTrack = trackAtCell(map, front);

	if (!rearTrack || !frontTrack) {
		const missing = !rearTrack ? rear : front;
		out.error(
			"start-not-track",
			`There is no track at (${missing.gx}, ${missing.gy}) to start a train on.`,
			where,
		);
		return;
	}
	if (rearTrack === frontTrack) {
		out.error(
			"start-same-cell",
			"A train's rear and front must be different cells.",
			where,
		);
		return;
	}
	// why: a train placed nose-out of an exit would leave the map the instant it moved.
	if (frontTrack.data.kind === "exit") {
		out.error(
			"start-on-exit",
			"A train cannot start with its front on an exit.",
			where,
		);
	}
	if (rearTrack.hasLevelCrossing() || frontTrack.hasLevelCrossing()) {
		out.error(
			"start-on-level-crossing",
			"A train cannot start standing on a level crossing.",
			where,
		);
	}
	checkStartTracksConnected(rear, front, rearTrack, frontTrack, out, where);
}

/**
 * why: with no map only the structural half runs, which is correct while the
 * timetable is edited against a railway that is not loaded.
 */
export function validateTimetable(
	tt: Timetable,
	map?: Map_ | null,
): TimetableIssue[] {
	const issues = validateTimetableStructure(tt);
	if (map) issues.push(...validateTimetableAgainstMap(tt, map));
	return issues;
}

/** why: warnings do not stop a timetable running. */
export function hasErrors(issues: readonly TimetableIssue[]): boolean {
	return issues.some((issue) => issue.severity === "error");
}

export function issuesForService(
	issues: readonly TimetableIssue[],
	ref: ServiceRef,
): TimetableIssue[] {
	return issues.filter((issue) => issue.serviceRef === ref);
}
