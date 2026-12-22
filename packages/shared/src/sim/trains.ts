/**
 * why: a train is a fixed number of cells laid back from its front. Each step it brakes
 * toward the nearest thing it must stop for. It never reads the timetable; the
 * runner tells it where it is due to stop.
 */

import { linkIndexForOffset } from "../railway/map/map-connectivity";
import type { Cell, TrainSpec } from "../railway/timetable/types";
import {
	CALL_ON_MAX_SPEED_MS,
	clearCallingOnSignal,
	clearedCallOnNode,
} from "./callingOn";
import { hitsRoadTraffic } from "./crossings";
import {
	isFacingSignal,
	leavesMap,
	nodeAt,
	nodeOf,
	pathOf,
	type RailGraph,
	type Seg,
	segLength,
	stepFrom,
} from "./graph";
import {
	followSeg,
	holderOf,
	liesAgainst,
	nextSeg,
	trainKeys,
} from "./occupancy";
import type { Route, SimState, Train, TrainWorking, WaitReason } from "./types";

/** why: RailOS's two default elements of 100 m; the look-ahead and split and join share it out in metres. */
const DEFAULT_TRAIN_LENGTH_M = 200;
/**
 * why: RailOS draws and occupies every train as two elements whatever their
 * length in metres. Track length sets how long a cell takes to cross, not how
 * many cells the train covers, so a train does not stretch over short track.
 */
export const TRAIN_CELLS = 2;
/** why: power can ask for more, but adhesion will not give it. */
const MAX_ACCEL = 1.0;
const G = 9.81;
/** why: closer than this counts as arrived, so the train does not creep up to the stop forever. */
const SNAP_M = 0.05;
/** why: the approach speed the brakes can always stop from, inside one step. */
const CREEP_SPEED = 1;
/** why: a signaller step of one element is limited to 15 km/h. */
const STEP_SPEED_MS = 15 / 3.6;

export type MoveEvent =
	| { type: "entered"; train: Train; seg: Seg; from: Seg }
	| { type: "cleared"; train: Train; seg: Seg }
	| { type: "left"; train: Train; seg: Seg }
	| { type: "stopped"; train: Train; reason: WaitReason }
	| { type: "spad"; train: Train; seg: Seg }
	| { type: "crash"; train: Train; other: Train }
	| { type: "crossingCrash"; train: Train; seg: Seg };

interface Ahead {
	/** why: metres to the nearest stop, or infinity when nothing ahead requires one. */
	authority: number;
	reason: WaitReason;
	/** why: metres per second the limits ahead allow right now, after braking for each one. */
	limit: number;
}

/** why: stops are planned on half the full brake, so a late application still stops short. */
const PLANNING_BRAKE_FRACTION = 0.5;
const planningBrake = (train: Train): number =>
	train.brakeRate * PLANNING_BRAKE_FRACTION;

function effectiveMaxSpeed(train: Train): number {
	const base =
		train.control.mode === "signaller" && train.signallerMaxSpeed !== null
			? Math.min(train.maxSpeed, train.signallerMaxSpeed)
			: train.maxSpeed;
	return train.callingOn ? Math.min(base, CALL_ON_MAX_SPEED_MS) : base;
}

export function trainFromSpec(
	id: number,
	headcode: string,
	description: string,
	spec: TrainSpec,
	working: TrainWorking,
): Train {
	const massKg = spec.massTonnes * 1000;
	return {
		id,
		headcode,
		description,
		massKg,
		powerW: spec.powerKw * 1000,
		brakeRate: (spec.brakeForceTonnes * G) / spec.massTonnes,
		maxSpeed: spec.maxSpeedKmh / 3.6,
		signallerMaxSpeed:
			spec.signallerSpeedKmh !== undefined
				? spec.signallerSpeedKmh / 3.6
				: null,
		lengthM: DEFAULT_TRAIN_LENGTH_M,
		segs: [],
		frontM: 0,
		speed: spec.startSpeedKmh / 3.6,
		status: "running",
		wait: null,
		control: { mode: "timetable" },
		reminder: null,
		callingOnAllowed: false,
		callingOn: false,
		allowedCallOnNode: null,
		working,
	};
}

/**
 * why: a rear cell that is an exit places the train just outside, front at the
 * exit's outer edge, so it enters rather than starting already on the map.
 */
export function startPosition(
	graph: RailGraph,
	lies: readonly number[],
	rear: Cell,
	front: Cell,
): { segs: Seg[]; frontM: number } | null {
	const rearId = nodeAt(graph, rear);
	const frontId = nodeAt(graph, front);
	const link = linkIndexForOffset(front.gx - rear.gx, front.gy - rear.gy);
	if (rearId === null || frontId === null || link === null) return null;
	const rearNode = nodeOf(graph, rearId);
	if (rearNode.kind === "exit" && rearNode.deadEnd !== null) {
		const dead = rearNode.deadEnd;
		return { segs: [{ node: rearId, entry: dead, exit: 8 - dead }], frontM: 0 };
	}
	const rearPath =
		rearNode.paths.find((p) => p.exit === link && p.rail === lies[rearId]) ??
		rearNode.paths.find((p) => p.exit === link);
	const step = stepFrom(graph, rearId, link);
	const frontSeg = step ? followSeg(graph, lies, step) : null;
	if (!rearPath || !frontSeg || frontSeg.node !== frontId) return null;
	const rearSeg = { node: rearId, entry: rearPath.entry, exit: rearPath.exit };
	return { segs: [rearSeg, frontSeg], frontM: segLength(graph, frontSeg) };
}

export function segsOccupied(
	graph: RailGraph,
	trains: readonly Train[],
	segs: readonly Seg[],
	except?: Train,
): boolean {
	const keys = trainKeys(
		graph,
		trains.filter((t) => t !== except),
	);
	return segs.some((seg) => holderOf(graph, keys, seg) !== undefined);
}

function front(train: Train): Seg {
	const seg = train.segs.at(-1);
	if (!seg) throw new Error(`${train.headcode} is not on the railway`);
	return seg;
}

function speedLimit(graph: RailGraph, seg: Seg): number {
	return (pathOf(graph, seg)?.speedKmh ?? 0) / 3.6;
}

/** why: the look-ahead has to cover the braking distance from the train's current speed. */
function horizon(train: Train): number {
	const v = Math.max(train.speed, effectiveMaxSpeed(train));
	return (v * v) / (2 * planningBrake(train)) + train.lengthM;
}

const locationOf = (graph: RailGraph, seg: Seg | null): string | null =>
	seg ? nodeOf(graph, seg.node).location : null;

function lookAhead(
	graph: RailGraph,
	state: SimState,
	train: Train,
	others: ReadonlyMap<number, number>,
	stopAt: string | null,
): Ahead {
	let seg = front(train);
	let dist = segLength(graph, seg) - train.frontM;
	let limit = Math.min(
		effectiveMaxSpeed(train),
		...train.segs.map((s) => speedLimit(graph, s)),
	);
	const bp = planningBrake(train);
	const reach = horizon(train);
	const allowedRedSignalNode =
		train.control.mode === "signaller"
			? train.control.allowedRedSignalNode
			: clearedCallOnNode(graph, state, train);
	while (dist < reach) {
		const next = nextSeg(graph, state.lies, seg);
		const reason = stopReason(
			graph,
			state,
			others,
			stopAt,
			seg,
			next,
			allowedRedSignalNode,
		);
		if (reason) return { authority: Math.max(0, dist), reason, limit };
		if (!next) break;
		const lim = speedLimit(graph, next);
		limit = Math.min(limit, Math.sqrt(lim * lim + 2 * bp * dist));
		dist += segLength(graph, next);
		seg = next;
	}
	return { authority: Number.POSITIVE_INFINITY, reason: null, limit };
}

/** why: `next` null means the train is leaving the railway, which is not itself a reason to stop. */
function stopReason(
	graph: RailGraph,
	state: SimState,
	others: ReadonlyMap<number, number>,
	stopAt: string | null,
	seg: Seg,
	next: Seg | null,
	allowedRedSignalNode: number | null,
): WaitReason {
	const here = locationOf(graph, seg);
	if (stopAt && here === stopAt && locationOf(graph, next) !== stopAt) {
		return "station";
	}
	if (!next) return leavesMap(graph, seg) ? null : "buffers";
	if (
		isFacingSignal(graph, next) &&
		state.aspects[next.node] === 0 &&
		next.node !== allowedRedSignalNode
	) {
		return "signal";
	}
	if (holderOf(graph, others, next) !== undefined) return "train";
	if (liesAgainst(graph, state.lies, next)) return "points";
	return null;
}

function nextSpeed(train: Train, ahead: Ahead, dt: number): number {
	const bp = planningBrake(train);
	const room = ahead.authority - SNAP_M;
	const curve =
		ahead.authority === Number.POSITIVE_INFINITY
			? Number.POSITIVE_INFINITY
			: Math.max(
					Math.sqrt(2 * bp * Math.max(0, room)),
					Math.min(CREEP_SPEED, ahead.authority / dt),
				);
	const target = Math.min(ahead.limit, curve);
	const v = train.speed;
	if (v > target) return Math.max(target, v - train.brakeRate * dt);
	const accel = Math.min(
		MAX_ACCEL,
		train.powerW / (train.massKg * Math.max(v, 0.1)),
	);
	return Math.min(target, v + accel * dt);
}

function applySignallerOrder(train: Train, ahead: Ahead): Ahead {
	if (train.control.mode !== "signaller") return ahead;
	if (train.control.order.kind === "stop") {
		return { authority: ahead.authority, reason: ahead.reason, limit: 0 };
	}
	if (train.control.order.kind === "step") {
		const stepDist = train.control.order.remainingM;
		return {
			authority: Math.min(ahead.authority, stepDist),
			reason: stepDist <= ahead.authority ? "signaller" : ahead.reason,
			limit: Math.min(ahead.limit, STEP_SPEED_MS),
		};
	}
	return ahead;
}

function canStopAtBoundary(train: Train, authority: number): boolean {
	return (
		train.speed <= CREEP_SPEED ||
		train.speed * train.speed <= 2 * train.brakeRate * authority + 0.5
	);
}

function stopTrainAtBoundary(
	train: Train,
	ahead: Ahead,
	wasMoving: boolean,
	isStopping: boolean,
	events: MoveEvent[],
): number {
	if (wasMoving || (train.wait === null && ahead.reason === "station")) {
		events.push({ type: "stopped", train, reason: ahead.reason });
	}
	train.speed = 0;
	train.status = "waiting";
	train.wait = ahead.reason ?? (isStopping ? "signaller" : null);
	if (
		train.control.mode === "signaller" &&
		train.control.order.kind === "step"
	) {
		train.control.order = { kind: "stop" };
		train.wait = ahead.reason ?? "signaller";
	}
	return ahead.authority;
}

function settleTrainMotion(
	train: Train,
	ahead: Ahead,
	move: number,
	wasMoving: boolean,
	isStopping: boolean,
	events: MoveEvent[],
): number {
	const reachesStop =
		move >= ahead.authority - 1e-6 &&
		(canStopAtBoundary(train, ahead.authority) || ahead.reason !== "signal");
	if (reachesStop) {
		return stopTrainAtBoundary(train, ahead, wasMoving, isStopping, events);
	}
	if (move > 0) {
		train.status = "running";
		train.wait = null;
	} else if (isStopping && train.speed === 0) {
		train.status = "waiting";
		train.wait =
			ahead.authority <= 1.0 && ahead.reason !== null
				? ahead.reason
				: "signaller";
	}
	return move;
}

function advanceStepOrder(train: Train, move: number): void {
	if (
		train.control.mode !== "signaller" ||
		train.control.order.kind !== "step"
	) {
		return;
	}
	const remaining = Math.max(0, train.control.order.remainingM - move);
	if (remaining <= SNAP_M) {
		train.control.order = { kind: "stop" };
		train.speed = 0;
		train.status = "waiting";
		train.wait = "signaller";
	} else {
		train.control.order = { kind: "step", remainingM: remaining };
	}
}

/** why: a dwelling, crashed, or finished train stands still. `stopAt` is the next place the runner says it is due. */
export function moveTrain(
	graph: RailGraph,
	state: SimState,
	train: Train,
	stopAt: string | null,
	dt: number,
	events: MoveEvent[],
): void {
	if (train.status !== "running" && train.status !== "waiting") return;

	const others = trainKeys(
		graph,
		state.trains.filter((t) => t !== train),
	);
	const ahead = applySignallerOrder(
		train,
		lookAhead(graph, state, train, others, stopAt),
	);
	const isStopping =
		train.control.mode === "signaller" && train.control.order.kind === "stop";

	const wasMoving = train.speed > 0;
	train.speed = nextSpeed(train, ahead, dt);
	const move = settleTrainMotion(
		train,
		ahead,
		train.speed * dt,
		wasMoving,
		isStopping,
		events,
	);
	advanceFront(graph, state, train, move, events);
	advanceStepOrder(train, move);
	dropRear(graph, train, events);
}

function consumeRedSignalAuthority(
	state: SimState,
	train: Train,
	node: number,
): boolean {
	const wasSignallerAllowed =
		train.control.mode === "signaller" &&
		train.control.allowedRedSignalNode === node;
	if (wasSignallerAllowed && train.control.mode === "signaller") {
		train.control.allowedRedSignalNode = null;
	}
	const wasCallOnAllowed = train.allowedCallOnNode === node;
	if (wasCallOnAllowed) {
		train.allowedCallOnNode = null;
		clearCallingOnSignal(state, node);
	}
	return wasSignallerAllowed || wasCallOnAllowed;
}

function recordEntryHazards(
	graph: RailGraph,
	state: SimState,
	train: Train,
	next: Seg,
	wasAllowed: boolean,
	events: MoveEvent[],
): void {
	if (
		!wasAllowed &&
		isFacingSignal(graph, next) &&
		state.aspects[next.node] === 0
	) {
		events.push({ type: "spad", train, seg: next });
	}
	// why: faster than a crawl onto a crossing whose barriers are not down is a strike, as RailOS treats it.
	if (hitsRoadTraffic(graph, state, next, train.speed)) {
		events.push({ type: "crossingCrash", train, seg: next });
	}
	const others = trainKeys(
		graph,
		state.trains.filter((t) => t !== train),
	);
	const hitId = holderOf(graph, others, next);
	const hit = state.trains.find((t) => t.id === hitId);
	if (hit) events.push({ type: "crash", train, other: hit });
}

function advanceFront(
	graph: RailGraph,
	state: SimState,
	train: Train,
	move: number,
	events: MoveEvent[],
): void {
	train.frontM += move;
	for (;;) {
		const current = front(train);
		const len = segLength(graph, current);
		if (train.frontM <= len + 1e-9 || leavesMap(graph, current)) return;
		const next = nextSeg(graph, state.lies, current);
		if (!next) {
			train.frontM = len;
			return;
		}
		train.frontM -= len;
		train.segs.push(next);
		events.push({ type: "entered", train, seg: next, from: current });
		const wasAllowed = consumeRedSignalAuthority(state, train, next.node);
		recordEntryHazards(graph, state, train, next, wasAllowed, events);
	}
}

/** why: a zero-length cell is crossed at once, so the front counts as through it. */
export function cellsInto(graph: RailGraph, seg: Seg, metres: number): number {
	const len = segLength(graph, seg);
	return len > 0 ? metres / len : 1;
}

/** why: past an exit's outer edge the front keeps counting, so the train runs off the map whole. */
function cellsBehindFront(graph: RailGraph, train: Train): number {
	return cellsInto(graph, front(train), train.frontM) + train.segs.length - 1;
}

function dropRear(graph: RailGraph, train: Train, events: MoveEvent[]): void {
	let behindFront = cellsBehindFront(graph, train);
	for (let rear = train.segs[0]; rear; rear = train.segs[0]) {
		if (behindFront - 1 < TRAIN_CELLS) return;
		if (train.segs.length === 1) {
			events.push({ type: "left", train, seg: rear });
			train.segs = [];
			return;
		}
		train.segs.shift();
		behindFront -= 1;
		events.push({ type: "cleared", train, seg: rear });
	}
}

export function approaching(
	graph: RailGraph,
	state: SimState,
	train: Train,
	route: Route,
): boolean {
	const [first] = route.segs;
	if (train.speed <= 0 || !first) return false;
	const v = train.speed;
	const reach = (v * v) / (2 * planningBrake(train)) + train.lengthM;
	let seg: Seg | null = front(train);
	let dist = segLength(graph, seg) - train.frontM;
	while (seg && dist < reach) {
		seg = nextSeg(graph, state.lies, seg);
		if (!seg) return false;
		if (seg.node === first.node && seg.entry === first.entry) return true;
		dist += segLength(graph, seg);
	}
	return false;
}

export function safeEntrySpeed(
	graph: RailGraph,
	state: SimState,
	train: Train,
): number {
	const others = trainKeys(
		graph,
		state.trains.filter((t) => t !== train),
	);
	const ahead = lookAhead(graph, state, train, others, null);
	const stop = Math.sqrt(2 * planningBrake(train) * ahead.authority);
	return Math.min(train.speed, ahead.limit, stop);
}

/**
 * why: rear first. The rear may stand part way into the first cell and the
 * front part way into the last, which is what the renderer clips to.
 */
export function trainSpans(
	graph: RailGraph,
	train: Train,
): { seg: Seg; from: number; to: number }[] {
	const spans: { seg: Seg; from: number; to: number }[] = [];
	const last = train.segs.length - 1;
	const lead = train.segs[last];
	if (!lead) return spans;
	const frontAt = cellsInto(graph, lead, train.frontM);
	// why: cells past an exit's outer edge are already off the map, so they must not be drawn.
	let remaining = TRAIN_CELLS - Math.max(0, frontAt - 1);
	for (let i = last; i >= 0 && remaining > 0; i--) {
		const seg = train.segs[i];
		if (!seg) continue;
		const frontHere = i === last ? Math.min(frontAt, 1) : 1;
		const covered = Math.min(frontHere, remaining);
		spans.unshift({ seg, from: frontHere - covered, to: frontHere });
		remaining -= covered;
	}
	return spans;
}
