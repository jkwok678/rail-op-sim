/**
 * why: the runner never moves a train. It decides when a train may go and
 * where it next stops, and listens for what the train reports.
 */

import { repeatHeadcode, repeatOffset } from "../railway/timetable/repeats";
import { formatSimTime, type SimTime } from "../railway/timetable/time";
import {
	type Action,
	type ActionOf,
	actionLocation,
	actionTime,
	type Service,
	type ServiceRef,
	type Timetable,
	type TrainSpec,
} from "../railway/timetable/types";
import { applyPatch } from "../util/patch";
import { clearCallingOnSignal } from "./callingOn";
import type { Chances } from "./chances";
import { countDelay, delayDeparture } from "./delays";
import {
	cellKey,
	type NodeId,
	nodeAt,
	nodeOf,
	placeName,
	type RailGraph,
	type Seg,
} from "./graph";
import type { PerformanceLog } from "./log";
import { announce } from "./messages";
import {
	crossesDiagonal,
	liesAgainst,
	nextSeg,
	sameSeg,
	sharesRail,
} from "./occupancy";
import { markOf } from "./reminders";
import { lockedHolder } from "./routeLock";
import { releaseOnReversal, releaseUnder } from "./routes";
import type { ServiceIndex } from "./serviceIndex";
import { reportIncident, reportTimed, type TrainEvent } from "./trainEvents";
import {
	cellsInto,
	hasPower,
	heldBehindTrain,
	isWrecked,
	safeEntrySpeed,
	segsOccupied,
	startPosition,
	TRAIN_CELLS,
	trainFromSpec,
} from "./trains";
import type {
	ExitArrivalView,
	Route,
	ServiceRun,
	SimState,
	Train,
	TrainStatus,
	TrainTimetableEntry,
	TrainTimetableRow,
	TrainTimetableState,
	TrainView,
	TrainWorking,
	UpcomingTrainView,
	WaitReason,
	WorkingRef,
} from "./types";

/** why: RailOS refuses a second timetabled action within 30 seconds of the last. */
const MIN_ACTION_GAP = 30;
/** why: a stop that gives no dwell still holds the train for RailOS's default half minute. */
const DEFAULT_DWELL = 30;

export interface RunnerContext {
	graph: RailGraph;
	state: SimState;
	services: ServiceIndex;
	/** why: kept off the state, so due times are worked out once for a new or resumed session. */
	runDue: readonly number[];
	log: PerformanceLog;
	chances: Chances;
	/** why: the railway never changes, so what a speed restriction can fall on is found once. */
	plainTrack: readonly NodeId[];
	/** why: kept off the state, so a session resumed works its aspects out afresh. */
	aspectInputsChanged: (inputs: readonly unknown[]) => boolean;
	onEvent?: ((event: TrainEvent) => void) | undefined;
}

function startOf(
	service: Service | undefined,
): ActionOf<"startNew" | "startNewShuttle"> | null {
	const start = service?.actions[0];
	return start?.kind === "startNew" || start?.kind === "startNewShuttle"
		? start
		: null;
}

/** why: works out each run's due time once so dispatchDue skips future runs without a service lookup. */
export function runDue(
	runs: readonly ServiceRun[],
	services: ServiceIndex,
): readonly number[] {
	return runs.map((run) => {
		const service = services.get(run.ref);
		const start = startOf(service);
		return service && start
			? start.time + repeatOffset(service, run.repeat)
			: Number.POSITIVE_INFINITY;
	});
}

export function expandRuns(tt: Timetable): ServiceRun[] {
	return tt.services.flatMap((service) => {
		const start = service.actions[0];
		if (start?.kind !== "startNew" && start?.kind !== "startNewShuttle") {
			return [];
		}
		// why: a shuttle re-uses the one train, so only its first repeat is introduced.
		const count =
			start.kind === "startNewShuttle" ? 1 : 1 + (service.repeat?.count ?? 0);
		return Array.from({ length: count }, (_, repeat) => ({
			ref: service.ref,
			repeat,
			status: "pending" as const,
			blockedReported: false,
			trainId: null,
		}));
	});
}

export const actionsOf = (ctx: RunnerContext, w: WorkingRef): Action[] =>
	ctx.services.get(w.ref)?.actions ?? [];

const offsetOf = (ctx: RunnerContext, w: WorkingRef): number => {
	const service = ctx.services.get(w.ref);
	return service ? repeatOffset(service, w.repeat) : 0;
};

export function dispatchDue(ctx: RunnerContext): void {
	const { runs, time } = ctx.state;
	for (let i = 0; i < runs.length; i++) {
		if (time < (ctx.runDue[i] ?? Number.POSITIVE_INFINITY)) continue;
		const run = runs[i];
		if (run?.status !== "pending") continue;
		const service = ctx.services.get(run.ref);
		const start = startOf(service);
		if (!service || !start) continue;
		dispatch(ctx, run, service, start);
	}
}

export interface Entrant {
	run: ServiceRun;
	service: Service;
	start: ActionOf<"startNew" | "startNewShuttle">;
	due: SimTime;
}

/** why: null once a run has started, and for one whose service creates no train. */
function pendingEntrant(ctx: RunnerContext, run: ServiceRun): Entrant | null {
	if (run.status !== "pending") return null;
	const service = ctx.services.get(run.ref);
	const start = service?.actions[0];
	if (
		!service ||
		(start?.kind !== "startNew" && start?.kind !== "startNewShuttle")
	) {
		return null;
	}
	const due = start.time + repeatOffset(service, run.repeat);
	return { run, service, start, due };
}

/** why: a run that is due but still pending is held because its entry is occupied, and stays the next one in. */
export function nextEntrants(ctx: RunnerContext): Entrant[] {
	const next = new Map<string, Entrant>();
	for (const run of ctx.state.runs) {
		const entrant = pendingEntrant(ctx, run);
		if (!entrant) continue;
		const { rear } = entrant.start;
		const rearId = nodeAt(ctx.graph, rear);
		if (rearId === null || nodeOf(ctx.graph, rearId).kind !== "exit") continue;
		const key = cellKey(rear);
		const current = next.get(key);
		if (current && current.due <= entrant.due) continue;
		next.set(key, entrant);
	}
	return [...next.values()];
}

/** why: as many as the operate panel has room for without a scroll bar of their own. */
const UPCOMING_LIMIT = 8;

export function upcomingTrains(ctx: RunnerContext): UpcomingTrainView[] {
	return ctx.state.runs
		.flatMap((run) => pendingEntrant(ctx, run) ?? [])
		.sort((a, b) => a.due - b.due)
		.flatMap((entrant) => {
			const rearId = nodeAt(ctx.graph, entrant.start.rear);
			return rearId === null
				? []
				: [{ ...entrant, rear: nodeOf(ctx.graph, rearId) }];
		})
		.slice(0, UPCOMING_LIMIT)
		.map(({ run, service, start, due, rear }) => ({
			ref: run.ref,
			repeat: run.repeat,
			headcode: repeatHeadcode(service, run.repeat),
			description: service.description ?? "",
			due,
			gx: start.rear.gx,
			gy: start.rear.gy,
			from: placeName(rear),
			rows: workingTimetableRows(ctx, run),
		}));
}

export function nextExitArrivals(
	ctx: RunnerContext,
	entrants: readonly Entrant[] = nextEntrants(ctx),
): ExitArrivalView[] {
	return entrants.map(({ run, service, start, due }) => ({
		gx: start.rear.gx,
		gy: start.rear.gy,
		headcode: repeatHeadcode(service, run.repeat),
		description: service.description ?? "",
		due,
	}));
}

/**
 * why: a route admits a train only where the cells they share are the route's
 * own start, in order, as when it is set from the exit the train enters by.
 * Anywhere else the train would hold that route's rails from the middle or
 * the wrong end, so the signals along it drop in front of the train it was
 * set for, and the rails behind the new train stay locked.
 */
function routeAdmits(
	graph: RailGraph,
	route: Route,
	segs: readonly Seg[],
): boolean {
	if (segs.some((seg) => crossesDiagonal(graph, route.segs, seg))) return false;
	const shared = segs.filter((seg) => sharesRail(graph, route.segs, seg));
	return shared.every((seg, i) => {
		const own = route.segs[i];
		return own !== undefined && sameSeg(own, seg);
	});
}

function startHeldByRoute(
	graph: RailGraph,
	state: SimState,
	segs: readonly Seg[],
): boolean {
	const routes = state.pending
		? [...state.routes, state.pending.route]
		: state.routes;
	return routes.some((route) => !routeAdmits(graph, route, segs));
}

/**
 * why: a train coming in also needs the first cell inside, because it does not
 * look out for a train standing there or for points set against it.
 */
function startBlocked(
	graph: RailGraph,
	state: SimState,
	segs: readonly Seg[],
): string | null {
	const lead = segs.at(-1);
	const inside =
		lead && nodeOf(graph, lead.node).kind === "exit"
			? nextSeg(graph, state.lies, lead)
			: null;
	const needed = inside ? [...segs, inside] : segs;
	if (segsOccupied(graph, state.trains, needed)) {
		return "its start position is occupied";
	}
	if (needed.some((seg) => lockedHolder(graph, state, seg))) {
		return "its start is on locked track";
	}
	if (needed.some((seg) => liesAgainst(graph, state.lies, seg))) {
		return "the points there are set against it";
	}
	return null;
}

function reportBlocked(
	ctx: RunnerContext,
	run: ServiceRun,
	headcode: string,
	why: string,
): void {
	if (run.blockedReported) return;
	ctx.log.warningOnScreen(
		ctx.state.time,
		`${headcode} is unable to start: ${why}.`,
	);
	run.blockedReported = true;
}

export const startingUnderSignaller = (
	order: "move" | "stop",
): Train["control"] => ({
	mode: "signaller",
	order: { kind: order },
	restoreLocation: null,
	allowedRedSignalNode: null,
});

/** why: not yet anywhere on the railway. Whoever makes it gives it a position. */
export function trainForRun(
	id: number,
	{ ref, repeat }: ServiceRun,
	service: Service,
	spec: TrainSpec,
	time: SimTime,
): Train {
	return trainFromSpec(
		id,
		repeatHeadcode(service, repeat),
		service.description ?? "",
		spec,
		{
			ref,
			repeat,
			index: 1,
			at: null,
			arrivedAt: null,
			lastActionAt: time,
			releaseAt: null,
			extraDwell: 0,
			heldReported: false,
			done: false,
		},
	);
}

function dispatch(
	ctx: RunnerContext,
	run: ServiceRun,
	service: Service,
	start: ActionOf<"startNew" | "startNewShuttle">,
): void {
	const { graph, state, log } = ctx;
	const headcode = repeatHeadcode(service, run.repeat);
	const position = startPosition(graph, state.lies, start.rear, start.front);
	if (!position || !service.train) {
		log.error(
			state.time,
			`${headcode} cannot be placed at its start position.`,
		);
		run.status = "done";
		return;
	}
	const blocked = startBlocked(graph, state, position.segs);
	if (blocked) {
		reportBlocked(ctx, run, headcode, blocked);
		return;
	}
	if (startHeldByRoute(graph, state, position.segs)) {
		reportBlocked(ctx, run, headcode, "a route is set against its start");
		return;
	}
	const train = trainForRun(
		state.nextTrainId++,
		run,
		service,
		service.train,
		state.time,
	);
	train.segs = position.segs;
	train.frontM = position.frontM;
	state.trains.push(train);
	releaseUnder(state, train);
	run.status = "running";
	run.trainId = train.id;
	introduce(ctx, train, start);
}

function introduce(
	ctx: RunnerContext,
	train: Train,
	start: ActionOf<"startNew" | "startNewShuttle">,
): void {
	const { graph, state, log } = ctx;
	const [rearSeg] = train.segs;
	const frontSeg = train.segs.at(-1);
	if (!rearSeg || !frontSeg) {
		throw new Error(`${train.headcode} was introduced with no segments`);
	}
	const rear = nodeOf(graph, rearSeg.node);
	const frontNode = nodeOf(graph, frontSeg.node);
	if (rear.kind === "exit") {
		train.speed = safeEntrySpeed(graph, state, train);
		train.status = train.speed > 0 ? "running" : "waiting";
		log.info(
			state.time,
			`${train.headcode} entered railway at ${placeName(rear)}`,
			start.warning,
		);
	} else {
		train.speed = 0;
		train.status = "dwelling";
		train.working.at = frontNode.location;
		log.info(
			state.time,
			`${train.headcode} created at ${placeName(frontNode)}`,
			start.warning,
		);
	}
	if (start.kind === "startNew" && start.signallerControl) {
		if (rear.kind === "exit") {
			train.control = startingUnderSignaller("move");
			if (train.speed <= 0) {
				train.status = "waiting";
				train.wait = null;
			}
		} else {
			train.control = startingUnderSignaller("stop");
			train.speed = 0;
			train.status = "waiting";
			train.wait = "signaller";
		}
		log.info(state.time, `${train.headcode} started under signaller control`);
	}
}

export const isCommand = (a: Action): boolean =>
	a.kind !== "stop" && a.kind !== "pass" && a.kind !== "finishExit";

/** why: null when something else is booked before the next stop. */
export function nextStop(
	actions: readonly Action[],
	from: number,
): { stop: ActionOf<"stop">; index: number } | null {
	for (const [index, a] of actions.entries()) {
		if (index < from) continue;
		if (a.kind === "stop") return { stop: a, index };
		if (isCommand(a)) return null;
	}
	return null;
}

export function stopTarget(ctx: RunnerContext, train: Train): string | null {
	const w = train.working;
	if (w.done || train.control.mode === "signaller") return null;
	return nextStop(actionsOf(ctx, w), w.index)?.stop.location ?? null;
}

export function nextActionText(ctx: RunnerContext, train: Train): string {
	const w = train.working;
	if (isWrecked(train)) return train.status;
	if (w.done) return "finished";
	const a = actionsOf(ctx, w)[w.index];
	return a ? describeAction(a, w.at, offsetOf(ctx, w)) : "";
}

export function hasArrived(ctx: RunnerContext, train: Train): boolean {
	const w = train.working;
	const a = actionsOf(ctx, w)[w.index];
	return !w.done && a?.kind === "stop" && a.location === w.at;
}

/** why: a kind with no short word falls through to the kind itself, so a new action still shows up. */
const ACTION_WORDS: Partial<Record<Action["kind"], string>> = {
	pass: "pass",
	changeDirection: "reverse",
	changeDescription: "rename",
	changeMaxSpeed: "new max speed",
	frontSplit: "split",
	rearSplit: "split",
	joinedBy: "joined by",
	finishNewService: "next service",
	finishToShuttle: "to shuttle",
	finishJoin: "join",
	finishExit: "exit",
	finishRemainHere: "terminates",
	finishShuttleRemainHere: "shuttle",
	finishShuttleNewService: "shuttle",
};

function describeAction(a: Action, at: string | null, offset: number): string {
	const departing = a.kind === "stop" && a.location === at;
	const verb =
		a.kind === "stop"
			? departing
				? "dep"
				: "arr"
			: (ACTION_WORDS[a.kind] ?? a.kind);
	const time =
		a.kind === "stop" && departing
			? (a.depart ?? a.arrive ?? null)
			: actionTime(a);
	const when = time === null ? null : formatSimTime(time + offset);
	return [verb, actionLocation(a), when].filter(Boolean).join(" ");
}

function formatStopAction(
	a: ActionOf<"stop">,
	offset: number,
): TrainTimetableRow {
	const arrival = a.arrive !== undefined && {
		time: formatSimTime(a.arrive + offset),
		label: `arr ${a.location}`,
	};
	const departure = a.depart !== undefined && {
		time: formatSimTime(a.depart + offset),
		label: `dep ${a.location}`,
	};
	if (arrival && departure) {
		return {
			time: `${arrival.time}–${departure.time}`,
			label: a.location,
			...(a.arrive !== a.depart && { split: { arrival, departure } }),
		};
	}
	return arrival || departure || { time: null, label: a.location };
}

type TimetableActionFormatters = {
	[K in Action["kind"]]: (a: ActionOf<K>, offset: number) => TrainTimetableRow;
};

const TIMETABLE_ACTION_FORMATTERS: TimetableActionFormatters = {
	startNew: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: "start",
	}),
	startNewService: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `from ${a.fromRef}`,
	}),
	startFromSplit: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `split from ${a.fromRef}`,
	}),
	stop: formatStopAction,
	pass: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `pass ${a.location}`,
	}),
	changeDirection: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: "reverse",
	}),
	changeDescription: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `rename "${a.description}"`,
	}),
	changeMaxSpeed: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `max ${a.maxSpeedKmh} km/h`,
	}),
	frontSplit: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `split → ${a.newRef}`,
	}),
	rearSplit: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `split → ${a.newRef}`,
	}),
	joinedBy: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `joined by ${a.otherRef}`,
	}),
	finishNewService: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `→ ${a.nextRef}`,
	}),
	finishJoin: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `join ${a.otherRef}`,
	}),
	finishToShuttle: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `→ shuttle ${a.nextRef}`,
	}),
	finishExit: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: "exit",
	}),
	finishRemainHere: () => ({ time: null, label: "terminates" }),
	startNewShuttle: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `shuttle ↔ ${a.otherRef}`,
	}),
	startShuttle: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `shuttle from ${a.fromRef}`,
	}),
	startFromShuttle: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `from shuttle ${a.fromRef}`,
	}),
	finishShuttleRemainHere: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `shuttle ↔ ${a.otherRef}`,
	}),
	finishShuttleNewService: (a, offset) => ({
		time: formatSimTime(a.time + offset),
		label: `shuttle ↔ ${a.otherRef} → ${a.nextRef}`,
	}),
};

function formatTimetableAction<K extends Action["kind"]>(
	a: ActionOf<K>,
	offset: number,
): TrainTimetableRow {
	return TIMETABLE_ACTION_FORMATTERS[a.kind](a, offset);
}

/** why: formatted once, with the repeat offset already applied, because a working's booked rows do not change. */
function workingTimetableRows(
	ctx: RunnerContext,
	w: WorkingRef,
): TrainTimetableRow[] {
	const offset = offsetOf(ctx, w);
	return actionsOf(ctx, w).map((a) => formatTimetableAction(a, offset));
}

export const trainTimetableRows = (
	ctx: RunnerContext,
	train: Train,
): TrainTimetableRow[] => workingTimetableRows(ctx, train.working);

/**
 * why: a finished working marks every remaining step done. A live train's
 * current action is next, and anything after it is still to come.
 */
export function timetableStepState(
	i: number,
	index: number,
	workingDone: boolean,
	status: TrainStatus,
): TrainTimetableState {
	if (i < index || (workingDone && status === "finished")) return "done";
	if (!workingDone && !isWrecked({ status }) && i === index) return "next";
	return "upcoming";
}

export function timetableEntries(
	rows: readonly TrainTimetableRow[],
	train: Pick<TrainView, "timetableIndex" | "workingDone" | "status">,
): TrainTimetableEntry[] {
	return rows.map((row, i) => ({
		...row,
		state: timetableStepState(
			i,
			train.timetableIndex,
			train.workingDone,
			train.status,
		),
	}));
}

export function workDwelling(ctx: RunnerContext, train: Train): void {
	for (let guard = 0; guard < 16 && train.status === "dwelling"; guard++) {
		if (!workOne(ctx, train)) return;
	}
}

function workOne(ctx: RunnerContext, train: Train): boolean {
	const w = train.working;
	const a = actionsOf(ctx, w)[w.index];
	if (!a) return false;
	switch (a.kind) {
		case "stop":
			if (a.location === w.at) departFromStop(ctx, train, a);
			else leaveWhenReady(ctx, train);
			return false;
		case "pass":
		case "finishExit":
			leaveWhenReady(ctx, train);
			return false;
		case "finishRemainHere":
			remainHere(ctx, train);
			return false;
		case "changeDirection":
		case "changeDescription":
		case "changeMaxSpeed":
		case "finishNewService":
			return runCommand(ctx, train, a);
		case "frontSplit":
		case "rearSplit":
			return splitTrain(ctx, train, a);
		case "joinedBy":
			return joinedBy(ctx, train, a);
		case "finishJoin":
			awaitJoin(ctx, train, a);
			return false;
		case "finishToShuttle":
		case "finishShuttleRemainHere":
		case "finishShuttleNewService":
			return runShuttleFinish(ctx, train, a);
		default:
			holdUnsupported(ctx, train, a);
			return false;
	}
}

const minDwell = (a: ActionOf<"stop">): number =>
	a.minDwellSeconds ?? DEFAULT_DWELL;

/** why: the train may not leave before the booked time, the dwell, and the gap since its last action. */
function releaseTime(w: TrainWorking, booked: number, dwell: number): number {
	const floors = [booked, w.lastActionAt + MIN_ACTION_GAP];
	if (w.arrivedAt !== null) floors.push(w.arrivedAt + dwell + w.extraDwell);
	return Math.max(...floors);
}

const bookedDeparture = (
	ctx: RunnerContext,
	w: TrainWorking,
	a: ActionOf<"stop">,
): SimTime => (a.depart ?? a.arrive ?? 0) + offsetOf(ctx, w);

const stopRelease = (
	ctx: RunnerContext,
	w: TrainWorking,
	a: ActionOf<"stop">,
): SimTime => releaseTime(w, bookedDeparture(ctx, w, a), minDwell(a));

const unbookedRelease = (w: TrainWorking): SimTime =>
	releaseTime(w, Number.NEGATIVE_INFINITY, DEFAULT_DWELL);

/**
 * why: null when a train standing at `w.at` has more to do there than leave.
 * RailOS looks past a new description or top speed, which take no time.
 */
export function expectedDeparture(
	ctx: RunnerContext,
	w: TrainWorking,
): { time: SimTime; index: number } | null {
	const actions = actionsOf(ctx, w);
	const index = actions.findIndex(
		(a, i) =>
			i >= w.index &&
			a.kind !== "changeDescription" &&
			a.kind !== "changeMaxSpeed",
	);
	const a = actions[index];
	if (!a || isCommand(a)) return null;
	if (a.kind === "stop" && a.location === w.at) {
		return { time: w.releaseAt ?? stopRelease(ctx, w, a), index: index + 1 };
	}
	return { time: w.releaseAt ?? unbookedRelease(w), index };
}

function delayedRelease(
	ctx: RunnerContext,
	train: Train,
	a: ActionOf<"stop">,
): SimTime {
	const w = train.working;
	const releaseAt = stopRelease(ctx, w, a);
	if (a.depart === undefined) return releaseAt;
	return delayDeparture(ctx, train, {
		location: a.location,
		arrivedAt: w.arrivedAt,
		booked: bookedDeparture(ctx, w, a),
		dwell: minDwell(a) + w.extraDwell,
		releaseAt,
	});
}

function departFromStop(
	ctx: RunnerContext,
	train: Train,
	a: ActionOf<"stop">,
): void {
	const w = train.working;
	const booked = bookedDeparture(ctx, w, a);
	w.releaseAt ??= delayedRelease(ctx, train, a);
	if (!isClearToLeave(ctx, train, w.releaseAt)) return;
	reportTimed(
		ctx,
		train,
		"departure",
		a.location,
		booked,
		// why: RailOS warns on a single-time departure only; a stop with both times warns on its arrival.
		markOf(
			train,
			a.warning && (a.arrive === undefined || a.depart === undefined),
			w.index,
			true,
		),
	);
	countDelay(ctx, train);
	w.index++;
	setOff(ctx, train);
}

function leaveWhenReady(ctx: RunnerContext, train: Train): void {
	const w = train.working;
	w.releaseAt ??= unbookedRelease(w);
	if (isClearToLeave(ctx, train, w.releaseAt)) setOff(ctx, train);
}

/**
 * why: a train that is due away but cannot move has not departed, so its
 * lateness keeps growing. `wait` is kept up from the moment it arrives,
 * because a train that has stood right ahead of it holds it until the line is
 * clear to the next signal, even if that one leaves first.
 */
function isClearToLeave(
	ctx: RunnerContext,
	train: Train,
	releaseAt: number,
): boolean {
	const { graph, state, log } = ctx;
	const behind = heldBehindTrain(graph, state, train);
	train.wait = behind ? "train" : null;
	if (state.time < releaseAt) return false;
	if (hasPower(train) && !behind) return true;
	const why = behind
		? "can't depart because there is a train in front"
		: "can't depart because it has no power";
	reportOnce(train, () =>
		log.warningOnScreen(
			state.time,
			`${train.headcode} ${why} at ${standingAt(ctx, train)}`,
		),
	);
	return false;
}

function setOff(ctx: RunnerContext, train: Train): void {
	const w = train.working;
	w.at = null;
	w.arrivedAt = null;
	w.releaseAt = null;
	w.extraDwell = 0;
	w.heldReported = false;
	w.lastActionAt = ctx.state.time;
	train.status = "waiting";
	train.wait = null;
}

function remainHere(ctx: RunnerContext, train: Train, warned?: boolean): void {
	const w = train.working;
	if (w.done) return;
	const mark = markOf(train, warned);
	w.done = true;
	train.status = "finished";
	const where = standingAt(ctx, train);
	ctx.log.info(
		ctx.state.time,
		`${train.headcode} terminated at ${where}`,
		mark,
	);
}

function holdUnsupported(ctx: RunnerContext, train: Train, a: Action): void {
	const w = train.working;
	if (w.heldReported) return;
	w.heldReported = true;
	ctx.log.warning(
		ctx.state.time,
		`${train.headcode} is held: "${a.kind}" is not supported by the simulator yet.`,
	);
}

type Command = ActionOf<
	| "changeDirection"
	| "changeDescription"
	| "changeMaxSpeed"
	| "finishNewService"
>;

function runCommand(ctx: RunnerContext, train: Train, a: Command): boolean {
	const w = train.working;
	const now = ctx.state.time;
	if (now < a.time + offsetOf(ctx, w) || now < w.lastActionAt + MIN_ACTION_GAP)
		return false;
	const where = standingAt(ctx, train);
	switch (a.kind) {
		case "changeDirection":
			reverse(ctx, train);
			ctx.log.info(
				now,
				`${train.headcode} changed direction at ${where}`,
				markOf(train, a.warning),
			);
			break;
		case "changeDescription":
			train.description = a.description;
			ctx.log.info(
				now,
				`${train.headcode} changed its description to '${a.description}' at ${where}`,
				markOf(train, a.warning),
			);
			break;
		case "changeMaxSpeed":
			train.maxSpeed = a.maxSpeedKmh / 3.6;
			ctx.log.info(
				now,
				`${train.headcode} changed its maximum speed to ${a.maxSpeedKmh} km/h at ${where}`,
				markOf(train, a.warning),
			);
			break;
		case "finishNewService":
			return becomeService(
				ctx,
				train,
				a.nextRef,
				where,
				undefined,
				undefined,
				a.warning,
			);
	}
	w.index++;
	w.lastActionAt = now;
	w.releaseAt = null;
	return true;
}

/** why: RailOS sets a repeat's `RunningEntry` when a train takes it over, and never clears it, even if the train is later removed. */
function markTakenOver(
	{ takenOver }: SimState,
	ref: ServiceRef,
	repeat: number,
): void {
	if (takenOver?.some((w) => w.ref === ref && w.repeat === repeat) === false) {
		takenOver.push({ ref, repeat });
	}
}

export function becomeService(
	ctx: RunnerContext,
	train: Train,
	nextRef: string,
	where: string,
	logMessage?: string,
	repeat?: number,
	warned?: boolean,
	takeReminder = true,
): boolean {
	const next = ctx.services.get(nextRef);
	const w = train.working;
	if (!next) {
		const current = actionsOf(ctx, w)[w.index];
		if (current) holdUnsupported(ctx, train, current);
		return false;
	}
	// why: read before the working changes, since the reminder is on the action being left.
	const mark = takeReminder ? markOf(train, warned) : false;
	const old = train.headcode;
	if (repeat !== undefined) w.repeat = repeat;
	train.headcode = repeatHeadcode(next, w.repeat);
	if (next.description) train.description = next.description;
	w.ref = next.ref;
	// why: clear unfired reminders from the previous working so they cannot fire if a shuttle or repeat returns to this ref.
	train.actionReminders = [];
	markTakenOver(ctx.state, next.ref, w.repeat);
	w.index = 1;
	w.lastActionAt = ctx.state.time;
	w.releaseAt = null;
	w.heldReported = false;
	w.done = false;
	ctx.log.info(
		ctx.state.time,
		logMessage ?? `${old} became new service ${train.headcode} at ${where}`,
		mark,
	);
	return true;
}

/** why: the old rear becomes the front, so the train leaves back the way it came without changing cells. */
export function reverse({ graph, state }: RunnerContext, train: Train): void {
	const lead = train.segs.at(-1);
	const rear = train.segs[0];
	if (!lead || !rear) return;
	releaseOnReversal(graph, state, train);
	const behind = cellsInto(graph, lead, train.frontM) + train.segs.length - 1;
	const rearInto = Math.max(0, behind - TRAIN_CELLS);
	train.segs = train.segs
		.map((s) => ({ node: s.node, entry: s.exit, exit: s.entry }))
		.reverse();
	train.frontM = (1 - rearInto) * segLengthOf(graph, rear);
}

export function segLengthOf(graph: RailGraph, seg: Seg): number {
	return (
		nodeOf(graph, seg.node).paths.find(
			(p) => p.entry === seg.entry && p.exit === seg.exit,
		)?.lengthM ?? 0
	);
}

interface Walked {
	seg: Seg;
	/** why: the points lie against the train, so a portion stood here would derail. */
	derail: boolean;
}

/** why: `1` walks ahead and `-1` walks back. The segment returned always faces the train. */
function walk(ctx: RunnerContext, from: Seg, dir: 1 | -1): Walked | null {
	const facing = dir === 1 ? from : flip(from);
	const next = nextSeg(ctx.graph, ctx.state.lies, facing);
	if (!next) return null;
	return {
		seg: dir === 1 ? next : flip(next),
		derail: liesAgainst(ctx.graph, ctx.state.lies, next),
	};
}

const flip = (seg: Seg): Seg => ({
	node: seg.node,
	entry: seg.exit,
	exit: seg.entry,
});

function standingAt(ctx: RunnerContext, train: Train): string {
	if (train.working.at) return train.working.at;
	const seg = train.segs[train.segs.length - 1];
	return seg ? placeName(nodeOf(ctx.graph, seg.node)) : "the railway";
}

/**
 * why: the working's stop wins, then the front cell, then the rear, so a split
 * is still named when the stop label is missing.
 */
function splitLocation(ctx: RunnerContext, train: Train): string | null {
	if (train.working.at) return train.working.at;
	const lead = train.segs[train.segs.length - 1];
	const mid = train.segs[0];
	if (lead) {
		const name = nodeOf(ctx.graph, lead.node).location;
		if (name) return name;
	}
	return mid ? nodeOf(ctx.graph, mid.node).location : null;
}

/** why: a hold is logged once per action, not on every tick it stays held. */
function reportOnce(train: Train, report: () => void): void {
	if (train.working.heldReported) return;
	train.working.heldReported = true;
	report();
}

function actionDue(ctx: RunnerContext, train: Train, time: number): boolean {
	const w = train.working;
	return (
		ctx.state.time >= time + offsetOf(ctx, w) &&
		ctx.state.time >= w.lastActionAt + MIN_ACTION_GAP
	);
}

/** why: RailOS takes the headcode increment from the train that is acting, not from the service it names. */
function linkedHeadcode(ctx: RunnerContext, train: Train, ref: string): string {
	const service = ctx.services.get(ref);
	if (!service) return ref.slice(-4);
	const parent = ctx.services.get(train.working.ref);
	return repeatHeadcode(
		applyPatch(service, { repeat: parent?.repeat ?? service.repeat }),
		train.working.repeat,
	);
}

interface SplitEnds {
	rear: [Seg, Seg];
	front: [Seg, Seg];
	/** why: cells the original train does not already occupy. They must be clear or the portion has nowhere to stand. */
	check: Walked[];
}

interface SplitWalks {
	mid: Seg;
	lead: Seg;
	fwd1: Walked | null;
	fwd2: Walked | null;
	rwd1: Walked | null;
	rwd2: Walked | null;
	numFwd: number;
	numFwdNamed: number;
	numRwd: number;
	numRwdNamed: number;
}

function countWalkReach(
	first: Walked | null,
	second: Walked | null,
	isNamed: (w: Walked) => boolean,
	baseCount: number,
	baseNamed: number,
): { count: number; named: number } {
	if (!first) return { count: baseCount, named: baseNamed };
	let count = baseCount + 1;
	let named = isNamed(first) ? baseCount + 1 : baseNamed;
	if (second) {
		count = baseCount + 2;
		if (isNamed(second)) named = baseCount + 2;
	}
	return { count, named };
}

function tryNamedSplit(w: SplitWalks): SplitEnds | null {
	const { mid, lead, fwd1, fwd2, rwd1, rwd2 } = w;
	if (w.numFwdNamed === 2 && fwd1 && fwd2) {
		return {
			rear: [mid, lead],
			front: [fwd1.seg, fwd2.seg],
			check: [fwd1, fwd2],
		};
	}
	if (
		w.numFwdNamed === 1 &&
		w.numRwdNamed >= 1 &&
		w.numRwd >= 2 &&
		fwd1 &&
		rwd1
	) {
		return {
			rear: [rwd1.seg, mid],
			front: [lead, fwd1.seg],
			check: [fwd1, rwd1],
		};
	}
	if (w.numRwdNamed >= 2 && w.numRwd === 3 && rwd1 && rwd2) {
		return {
			rear: [rwd2.seg, rwd1.seg],
			front: [mid, lead],
			check: [rwd1, rwd2],
		};
	}
	return null;
}

function tryOverhangSplit(w: SplitWalks): SplitEnds | null {
	const { mid, lead, fwd1, fwd2, rwd1 } = w;
	if (w.numFwdNamed === 1 && w.numFwd === 2 && fwd1 && fwd2) {
		return {
			rear: [mid, lead],
			front: [fwd1.seg, fwd2.seg],
			check: [fwd1, fwd2],
		};
	}
	if (w.numFwd >= 1 && w.numRwdNamed >= 1 && w.numRwd >= 2 && fwd1 && rwd1) {
		return {
			rear: [rwd1.seg, mid],
			front: [lead, fwd1.seg],
			check: [fwd1, rwd1],
		};
	}
	return null;
}

/**
 * why: RailOS tries two cells ahead, then one each way, then two behind, and
 * only then lets the front overhang the name. The first arrangement that fits wins.
 */
function splitEnds(
	ctx: RunnerContext,
	train: Train,
	location: string,
): SplitEnds | "short" | "points" | "train" {
	const mid = train.segs[0];
	const lead = train.segs[train.segs.length - 1];
	if (!mid || !lead || mid === lead) return "short";

	const fwd1 = walk(ctx, lead, 1);
	const fwd2 = fwd1 ? walk(ctx, fwd1.seg, 1) : null;
	const rwd1 = walk(ctx, mid, -1);
	const rwd2 = rwd1 ? walk(ctx, rwd1.seg, -1) : null;
	const isNamed = (w: Walked) =>
		nodeOf(ctx.graph, w.seg.node).location === location;
	const fwd = countWalkReach(fwd1, fwd2, isNamed, 0, 0);
	const rwd = countWalkReach(
		rwd1,
		rwd2,
		isNamed,
		1,
		nodeOf(ctx.graph, mid.node).location === location ? 1 : 0,
	);
	const walks: SplitWalks = {
		mid,
		lead,
		fwd1,
		fwd2,
		rwd1,
		rwd2,
		numFwd: fwd.count,
		numFwdNamed: fwd.named,
		numRwd: rwd.count,
		numRwdNamed: rwd.named,
	};

	const chosen = tryNamedSplit(walks) ?? tryOverhangSplit(walks);
	if (!chosen) return "short";
	if (chosen.check.some((w) => w.derail)) return "points";
	const occupied = segsOccupied(
		ctx.graph,
		ctx.state.trains,
		chosen.check.map((w) => w.seg),
		train,
	);
	return occupied ? "train" : chosen;
}

function placePortion(
	graph: RailGraph,
	train: Train,
	rear: Seg,
	front: Seg,
): void {
	train.segs = [rear, front];
	train.frontM = segLengthOf(graph, front);
	train.speed = 0;
	train.status = "dwelling";
	train.wait = null;
}

/**
 * why: mass and power are shared as the timetable says, or equally. Length
 * goes with the mass. Brake rate and maximum speed are not shared, because
 * neither is a quantity of the train that can be divided.
 */
function splitTrain(
	ctx: RunnerContext,
	train: Train,
	a: ActionOf<"frontSplit" | "rearSplit">,
): boolean {
	if (!actionDue(ctx, train, a.time)) return false;
	const where = splitLocation(ctx, train);
	if (!where) {
		reportOnce(train, () =>
			ctx.log.errorOnScreen(
				ctx.state.time,
				`${train.headcode} failed to split - location too short at ${standingAt(ctx, train)}`,
			),
		);
		return false;
	}
	const ends = splitEnds(ctx, train, where);
	if (ends === "short") {
		reportOnce(train, () =>
			ctx.log.errorOnScreen(
				ctx.state.time,
				`${train.headcode} failed to split - location too short at ${where}`,
			),
		);
		return false;
	}
	if (ends === "points" || ends === "train") {
		// why: stamping the action time now makes the next attempt wait out the action gap.
		train.working.lastActionAt = ctx.state.time;
		const why =
			ends === "points" ? "points set wrongly" : "other train obstructing";
		reportOnce(train, () =>
			ctx.log.warningOnScreen(
				ctx.state.time,
				`${train.headcode} unable to split - ${why} at ${where}`,
			),
		);
		return false;
	}

	const service = ctx.services.get(a.newRef);
	if (!service) {
		reportOnce(train, () =>
			ctx.log.error(
				ctx.state.time,
				`${train.headcode} failed to split - no service ${a.newRef}`,
			),
		);
		return false;
	}

	const now = ctx.state.time;
	const { massPercent = 50, powerPercent = 50 } = a;
	const newMass = (train.massKg * massPercent) / 100;
	const newPower = (train.powerW * powerPercent) / 100;
	const newLengthM = (train.lengthM * massPercent) / 100;
	train.massKg -= newMass;
	train.powerW -= newPower;
	train.lengthM -= newLengthM;
	const frontSplit = a.kind === "frontSplit";
	if (frontSplit) train.working.extraDwell += MIN_ACTION_GAP;

	const portion = portionTrain(
		ctx,
		train,
		service,
		newMass,
		newPower,
		newLengthM,
		where,
	);
	if (!frontSplit) portion.working.extraDwell += MIN_ACTION_GAP;
	const [rearRear, rearFront] = ends.rear;
	const [frontRear, frontFront] = ends.front;
	if (frontSplit) {
		placePortion(ctx.graph, train, rearRear, rearFront);
		placePortion(ctx.graph, portion, frontRear, frontFront);
	} else {
		placePortion(ctx.graph, train, frontRear, frontFront);
		placePortion(ctx.graph, portion, rearRear, rearFront);
	}
	ctx.state.trains.push(portion);
	// why: the front portion can stand a cell ahead of where the whole train did.
	for (const part of [train, portion]) releaseUnder(ctx.state, part);

	const other = portion.headcode;
	const side = frontSplit ? "front" : "rear";
	ctx.log.info(
		now,
		`${train.headcode} split mass%-Power% = ${massPercent}-${powerPercent} from ${side} to ${other} at ${where}`,
		markOf(train, a.warning),
	);
	// why: the new train is created by its own first action, so that action's flag decides.
	ctx.log.info(
		now,
		`${other} created at ${where}`,
		service.actions.at(0)?.warning,
	);

	train.working.index++;
	train.working.lastActionAt = now;
	train.working.releaseAt = null;
	train.working.heldReported = false;
	train.working.at = where;
	return true;
}

function portionTrain(
	ctx: RunnerContext,
	parent: Train,
	service: Service,
	massKg: number,
	powerW: number,
	lengthM: number,
	where: string,
): Train {
	const now = ctx.state.time;
	const portion = trainFromSpec(
		ctx.state.nextTrainId++,
		linkedHeadcode(ctx, parent, service.ref),
		service.description ?? parent.description,
		{
			startSpeedKmh: 0,
			maxSpeedKmh: parent.maxSpeed * 3.6,
			massTonnes: massKg / 1000,
			brakeForceTonnes: 1,
			powerKw: powerW / 1000,
		},
		{
			ref: service.ref,
			repeat: parent.working.repeat,
			index: 1,
			at: where,
			arrivedAt: parent.working.arrivedAt,
			lastActionAt: now,
			releaseAt: null,
			extraDwell: 0,
			heldReported: false,
			done: false,
		},
	);
	markTakenOver(ctx.state, service.ref, parent.working.repeat);
	portion.massKg = massKg;
	portion.powerW = powerW;
	portion.failed = parent.failed;
	portion.brakeRate = parent.brakeRate;
	portion.maxSpeed = parent.maxSpeed;
	portion.signallerMaxSpeed = parent.signallerMaxSpeed;
	portion.lengthM = lengthM;
	return portion;
}

/**
 * why: repeats still left return to the alternating service. The last repeat
 * forms the non-repeating service, unless this finish is to stay here.
 */
function runShuttleFinish(
	ctx: RunnerContext,
	train: Train,
	a: ActionOf<
		"finishToShuttle" | "finishShuttleRemainHere" | "finishShuttleNewService"
	>,
): boolean {
	if (!actionDue(ctx, train, a.time)) return false;
	const where = standingAt(ctx, train);
	if (a.kind === "finishToShuttle") {
		return becomeService(ctx, train, a.nextRef, where, undefined, 0, a.warning);
	}
	const total = ctx.services.get(train.working.ref)?.repeat?.count ?? 0;
	if (train.working.repeat < total) {
		return becomeService(
			ctx,
			train,
			a.otherRef,
			where,
			undefined,
			train.working.repeat + 1,
			a.warning,
		);
	}
	if (a.kind === "finishShuttleRemainHere") {
		remainHere(ctx, train, a.warning);
		return false;
	}
	return becomeService(ctx, train, a.nextRef, where, undefined, 0, a.warning);
}

/**
 * why: a shuttle with repeats left returns to the service it alternates with.
 * Its last repeat forms the non-repeating service, when it has one.
 */
export interface ServiceHandover {
	ref: string;
	repeat: number;
	actionIndex: number;
}

export function handoverTarget(
	ctx: RunnerContext,
	train: Train,
): ServiceHandover | null {
	const actions = actionsOf(ctx, train.working);
	const w = train.working;
	for (const [k, a] of actions.slice(w.index).entries()) {
		const i = w.index + k;
		if (a.kind === "finishNewService") {
			return { ref: a.nextRef, repeat: w.repeat, actionIndex: i };
		}
		if (a.kind === "finishToShuttle") {
			return { ref: a.nextRef, repeat: 0, actionIndex: i };
		}
		if (
			a.kind === "finishShuttleRemainHere" ||
			a.kind === "finishShuttleNewService"
		) {
			const total = ctx.services.get(w.ref)?.repeat?.count ?? 0;
			if (w.repeat < total) {
				return { ref: a.otherRef, repeat: w.repeat + 1, actionIndex: i };
			}
			if (a.kind === "finishShuttleNewService") {
				return { ref: a.nextRef, repeat: 0, actionIndex: i };
			}
			return null;
		}
	}
	return null;
}

const JOIN_PARTNER = {
	joinedBy: "finishJoin",
	finishJoin: "joinedBy",
} as const;

/**
 * why: the partner must be the same repeat and stopped on the matching
 * action, or the two ends are not this couple.
 */
function joinPartner(
	ctx: RunnerContext,
	train: Train,
	otherRef: string,
	expect: "joinedBy" | "finishJoin",
): Train | undefined {
	return ctx.state.trains.find((other) => {
		if (other === train || other.working.done || other.speed > 0) return false;
		if (other.control.mode !== "timetable") return false;
		if (other.working.ref !== otherRef) return false;
		if (other.working.repeat !== train.working.repeat) return false;
		const action = actionsOf(ctx, other.working)[other.working.index];
		return action?.kind === expect && action.otherRef === train.working.ref;
	});
}

function trainsAdjacent(ctx: RunnerContext, a: Train, b: Train): boolean {
	const touches = (from: Train, to: Train): boolean => {
		const [rear] = from.segs;
		const front = from.segs.at(-1);
		if (!rear || !front) return false;
		const ahead = nextSeg(ctx.graph, ctx.state.lies, front);
		const behindRaw = nextSeg(ctx.graph, ctx.state.lies, flip(rear));
		const cells = [ahead?.node, behindRaw?.node].filter(
			(n): n is number => n !== undefined,
		);
		return to.segs.some((s) => cells.includes(s.node));
	};
	return touches(a, b) || touches(b, a);
}

/**
 * why: a stop forced by the train ahead still counts as arriving for the join.
 * The platform end is not the only place the couple can form.
 */
function dwellForJoin(ctx: RunnerContext, train: Train): void {
	if (train.status === "dwelling" || train.speed > 0) return;
	if (train.control.mode !== "timetable" || train.working.done) return;
	const a = actionsOf(ctx, train.working)[train.working.index];
	if (a?.kind !== "joinedBy" && a?.kind !== "finishJoin") return;
	const partner = joinPartner(ctx, train, a.otherRef, JOIN_PARTNER[a.kind]);
	if (!partner || !trainsAdjacent(ctx, train, partner)) return;
	train.status = "dwelling";
	train.wait = null;
	train.working.at ??= partner.working.at ?? standingAt(ctx, train);
	train.working.arrivedAt ??= ctx.state.time;
	train.working.releaseAt = null;
}

function joinedBy(
	ctx: RunnerContext,
	train: Train,
	a: ActionOf<"joinedBy">,
): boolean {
	if (!actionDue(ctx, train, a.time)) return false;
	const where = standingAt(ctx, train);
	const partner = joinPartner(ctx, train, a.otherRef, "finishJoin");
	if (!partner || !trainsAdjacent(ctx, train, partner)) {
		reportOnce(train, () =>
			ctx.log.warningOnScreen(
				ctx.state.time,
				`${train.headcode} waiting to be joined by ${linkedHeadcode(ctx, train, a.otherRef)} at ${where}`,
			),
		);
		return false;
	}
	if (partner.failed) return false;
	return couple(ctx, train, partner, where, a.warning);
}

function refuseJoin(ctx: RunnerContext, train: Train): void {
	if (train.joinRefused) return;
	train.joinRefused = true;
	announce(ctx, {
		level: "warning",
		text: `${train.headcode}: A failed train can't join another under timetable control`,
	});
}

/** why: the train being joined onto does the couple. This end only waits. */
function awaitJoin(
	ctx: RunnerContext,
	train: Train,
	a: ActionOf<"finishJoin">,
): void {
	if (!actionDue(ctx, train, a.time)) return;
	if (train.failed) {
		refuseJoin(ctx, train);
		return;
	}
	const partner = joinPartner(ctx, train, a.otherRef, "joinedBy");
	if (partner && trainsAdjacent(ctx, train, partner)) return;
	reportOnce(train, () =>
		ctx.log.warningOnScreen(
			ctx.state.time,
			`${train.headcode} waiting to join ${linkedHeadcode(ctx, train, a.otherRef)} at ${standingAt(ctx, train)}`,
		),
	);
}

/** why: with neither part working, RailOS leaves a train that can never move. Here it keeps all its power, for a repair to bring back. */
function joinPower(into: Train, absorbed: Train): void {
	const working = [into, absorbed].filter(hasPower);
	const parts = working.length > 0 ? working : [into, absorbed];
	into.failed = parts.some((part) => part.failed);
	into.powerW = parts.reduce((sum, part) => sum + part.powerW, 0);
	into.joinRefused = false;
}

/** why: a timetabled join and a signaller join both fold one train into the other and remove it. */
export function mergeTrainInto(
	ctx: RunnerContext,
	into: Train,
	absorbed: Train,
): void {
	const mass = into.massKg + absorbed.massKg;
	into.brakeRate =
		(into.brakeRate * into.massKg + absorbed.brakeRate * absorbed.massKg) /
		mass;
	into.massKg = mass;
	joinPower(into, absorbed);
	into.maxSpeed = Math.min(into.maxSpeed, absorbed.maxSpeed);
	if (absorbed.signallerMaxSpeed !== null) {
		into.signallerMaxSpeed =
			into.signallerMaxSpeed !== null
				? Math.min(into.signallerMaxSpeed, absorbed.signallerMaxSpeed)
				: absorbed.signallerMaxSpeed;
	}
	into.lengthM += absorbed.lengthM;
	if (absorbed.reminder && !into.reminder) {
		into.reminder = absorbed.reminder;
	} else if (absorbed.reminder && into.reminder) {
		into.reminder = `${into.reminder}; ${absorbed.reminder}`;
	}

	absorbed.callingOn = false;
	if (absorbed.allowedCallOnNode !== null) {
		clearCallingOnSignal(ctx.state, absorbed.allowedCallOnNode);
		absorbed.allowedCallOnNode = null;
	}

	absorbed.working.done = true;
	absorbed.status = "finished";
	absorbed.speed = 0;
	const run = ctx.state.runs.find((r) => r.trainId === absorbed.id);
	if (run) run.status = "done";
	ctx.state.trains = ctx.state.trains.filter((t) => t !== absorbed);
}

/** why: the join waits out the action gap after the later of the two trains reached its action. */
function couple(
	ctx: RunnerContext,
	train: Train,
	partner: Train,
	where: string,
	warned?: boolean,
): boolean {
	const gate = Math.max(
		train.working.lastActionAt,
		partner.working.lastActionAt,
	);
	if (ctx.state.time < gate + MIN_ACTION_GAP) {
		if (train.working.lastActionAt < gate) train.working.lastActionAt = gate;
		return false;
	}
	const ready = (t: Train): number =>
		(t.working.arrivedAt ?? ctx.state.time) + t.working.extraDwell;
	if (ready(partner) > ready(train)) {
		train.working.arrivedAt = partner.working.arrivedAt;
		train.working.extraDwell = partner.working.extraDwell;
	}
	mergeTrainInto(ctx, train, partner);

	const now = ctx.state.time;
	ctx.log.info(
		now,
		`${train.headcode} joined by ${partner.headcode} at ${where}`,
		markOf(train, warned),
	);
	train.working.index++;
	train.working.lastActionAt = now;
	train.working.releaseAt = null;
	train.working.heldReported = false;
	return true;
}

function missedWhere(ctx: RunnerContext, train: Train, a: Action): string {
	return actionLocation(a) ?? standingAt(ctx, train);
}

function missBetween(
	ctx: RunnerContext,
	train: Train,
	from: number,
	to: number,
): void {
	const actions = actionsOf(ctx, train.working);
	for (const a of actions.slice(from, to)) {
		const where = missedWhere(ctx, train, a);
		if (a.kind === "stop") {
			ctx.state.counters.missedStops++;
			reportIncident(
				ctx,
				train,
				"missedStop",
				`${train.headcode} missed its stop at ${a.location}`,
			);
			continue;
		}
		const missed = missedEvent(train.headcode, a, where);
		if (!missed) continue;
		ctx.state.counters.otherMissedEvents++;
		reportIncident(ctx, train, "missedEvent", missed);
	}
}

const MISSED_EVENT_PHRASE: Partial<Record<Action["kind"], string>> = {
	pass: "missed passing",
	frontSplit: "failed to split at",
	rearSplit: "failed to split at",
	joinedBy: "failed to be joined by another train at",
	finishJoin: "failed to join another train at",
	finishNewService: "failed to form a new service at",
	finishToShuttle: "failed to form a new service at",
	finishShuttleRemainHere: "failed to form a new service at",
	finishShuttleNewService: "failed to form a new service at",
	finishRemainHere: "failed to terminate at",
};

/** why: null when that kind is not a counted miss, so it is neither logged nor numbered. */
function missedEvent(
	headcode: string,
	a: Action,
	where: string,
): string | null {
	const phrase = MISSED_EVENT_PHRASE[a.kind];
	return phrase ? `${headcode} ${phrase} ${where}` : null;
}

/**
 * why: -1 when something other than a stop or pass comes first, so a later
 * booking of the same name is not this call.
 */
function findBooking(
	actions: Action[],
	from: number,
	location: string,
): number {
	for (const [k, a] of actions.slice(from).entries()) {
		if (a.kind !== "stop" && a.kind !== "pass") return -1;
		if (a.location === location) return from + k;
	}
	return -1;
}

/** why: a train held at a signal or behind another, short of the platform's end, has still arrived. */
export function onStopped(
	ctx: RunnerContext,
	train: Train,
	reason: WaitReason,
): void {
	const target = stopTarget(ctx, train);
	const front = train.segs.at(-1);
	const here = front ? nodeOf(ctx.graph, front.node).location : null;
	const arrives =
		reason === "station" || reason === "signal" || reason === "train";
	if (target && here === target && arrives) onStationStop(ctx, train, target);
	dwellForJoin(ctx, train);
}

export function onEnterLocation(
	ctx: RunnerContext,
	train: Train,
	location: string,
): void {
	const w = train.working;
	if (w.done || train.control.mode === "signaller") return;
	const actions = actionsOf(ctx, w);
	const j = findBooking(actions, w.index, location);
	if (j < 0) return;
	missBetween(ctx, train, w.index, j);
	w.index = j;
	const a = actions[j];
	if (a?.kind !== "pass") return;
	reportTimed(
		ctx,
		train,
		"pass",
		location,
		a.time + offsetOf(ctx, w),
		markOf(train, a.warning),
	);
	w.index++;
	w.lastActionAt = ctx.state.time;
}

function onStationStop(
	ctx: RunnerContext,
	train: Train,
	location: string,
): void {
	const w = train.working;
	const a = actionsOf(ctx, w)[w.index];
	if (a?.kind !== "stop" || a.location !== location) return;
	const booked = (a.arrive ?? a.depart ?? 0) + offsetOf(ctx, w);
	reportTimed(
		ctx,
		train,
		"arrival",
		location,
		booked,
		markOf(train, a.warning),
	);
	arriveAt(w, a, ctx.state.time);
	train.status = "dwelling";
}

export function arriveAt(
	w: TrainWorking,
	a: ActionOf<"stop">,
	time: SimTime,
): void {
	w.at = a.location;
	w.arrivedAt = time;
	w.lastActionAt = time;
	w.releaseAt = null;
	// why: a stop with one time is an arrival only. With both, the departure is still to come.
	if (a.arrive === undefined || a.depart === undefined) w.index++;
}

export function onLeftRailway(
	ctx: RunnerContext,
	train: Train,
	seg: Seg,
): void {
	const { graph, state } = ctx;
	const w = train.working;
	const node = nodeOf(graph, seg.node);
	const actions = actionsOf(ctx, w);
	const j = actions.findIndex(
		(a, i) => i >= w.index && a.kind === "finishExit",
	);
	const finish = actions[j];
	const run = state.runs.find((r) => r.trainId === train.id);
	if (run) run.status = "done";
	if (w.done || finish?.kind !== "finishExit") {
		if (!w.done) {
			missBetween(ctx, train, w.index, actions.length);
			state.counters.unexpectedExits++;
			reportIncident(
				ctx,
				train,
				"unexpectedExit",
				`${train.headcode} left the railway unexpectedly at ${placeName(node)}`,
			);
		}
		return;
	}
	missBetween(ctx, train, w.index, j);
	const here = cellKey(node.cell);
	if (!finish.exits.some((c) => cellKey(c) === here)) {
		state.counters.incorrectExits++;
		reportIncident(
			ctx,
			train,
			"wrongExit",
			`${train.headcode} left the railway at the wrong exit, ${placeName(node)}`,
		);
		return;
	}
	reportTimed(
		ctx,
		train,
		"exit",
		placeName(node),
		finish.time + offsetOf(ctx, w),
		markOf(train, finish.warning, j),
	);
}
