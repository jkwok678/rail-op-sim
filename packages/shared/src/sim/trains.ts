/**
 * why: a train is a fixed number of cells laid back from its front. Each step it brakes
 * toward the nearest thing it must stop for. It never reads the timetable; the
 * runner tells it where it is due to stop. As in RailOS, a train obeys signals and
 * little else: it does not look out for points set against it, nor, when it runs
 * to its timetable, for a train ahead.
 */

import { linkIndexForOffset } from "../railway/map/map-connectivity";
import type { Cell, TrainSpec } from "../railway/timetable/types";
import {
	CALL_ON_MAX_SPEED_MS,
	clearCallingOnSignal,
	clearedCallOnNode,
} from "./callingOn";
import { hitsRoadTraffic } from "./crossings";
import { FAILED_LIMIT_KMH, slowsTrains } from "./failures";
import {
	isFacingSignal,
	leavesMap,
	nodeAt,
	nodeOf,
	occKeyOf,
	pathOf,
	type RailGraph,
	type Seg,
	segLength,
	stepFrom,
} from "./graph";
import {
	crossesDiagonal,
	followSeg,
	liesAgainst,
	nextSeg,
	sharesRail,
	trainKeys,
} from "./occupancy";
import type { SimState, Train, TrainWorking, WaitReason } from "./types";

/** why: RailOS's two default elements of 100 m; the look-ahead and split and join share it out in metres. */
const DEFAULT_TRAIN_LENGTH_M = 200;
/**
 * why: RailOS draws and occupies every train as two elements whatever their
 * length in metres. Track length sets how long a cell takes to cross, not how
 * many cells the train covers, so a train does not stretch over short track.
 */
export const TRAIN_CELLS = 2;
const G = 9.81;
/** why: RailOS takes 80% of a train's power as reaching the rail. */
const POWER_AT_RAIL = 0.8;
/** why: how fast a train with no power slows down, in m/s², as in RailOS. */
const COASTING_BRAKE = 0.03;
/** why: as in RailOS, buffers met at up to 1 km/h stop a train without harm. */
const BUFFER_SPEED_MS = 1 / 3.6;
/** why: closer than this counts as arrived, so the train does not creep up to the stop forever. */
const SNAP_M = 0.05;
/** why: the approach speed the brakes can always stop from, inside one step. */
const CREEP_SPEED = 1;
/** why: a signaller step of one element is limited to 15 km/h. */
const STEP_SPEED_MS = 15 / 3.6;

export type MoveEvent =
	| {
			type: "entered";
			train: Train;
			seg: Seg;
			from: Seg;
			/** why: the signal's calling-on is cleared before the event is dealt with. */
			calledOn: boolean;
	  }
	| { type: "left"; train: Train; seg: Seg }
	| { type: "stopped"; train: Train; reason: WaitReason }
	| { type: "spad"; train: Train; seg: Seg }
	| { type: "crash"; train: Train; others: Train[] }
	| { type: "crossingCrash"; train: Train; seg: Seg }
	| { type: "bufferCrash"; train: Train; seg: Seg }
	| { type: "derailed"; train: Train; seg: Seg };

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

/** why: a failed train keeps its `powerW`, so a repair has nothing to restore. */
export const hasPower = (train: Train): boolean =>
	train.powerW > 0 && !train.failed;

/** why: a wreck stays where it is until the signaller removes it. */
export const isWrecked = (train: Pick<Train, "status">): boolean =>
	train.status === "crashed" || train.status === "derailed";

export function effectiveMaxSpeed(train: Train): number {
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
		failed: false,
		joinRefused: false,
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
		actionReminders: [],
		callingOn: false,
		allowedCallOnNode: null,
		delayS: 0,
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
	return trains.some(
		(train) =>
			train !== except &&
			segs.some(
				(seg) =>
					sharesRail(graph, train.segs, seg) ||
					crossesDiagonal(graph, train.segs, seg),
			),
	);
}

function front(train: Train): Seg {
	const seg = train.segs.at(-1);
	if (!seg) throw new Error(`${train.headcode} is not on the railway`);
	return seg;
}

export function speedLimit(
	graph: RailGraph,
	state: SimState,
	seg: Seg,
): number {
	const booked = pathOf(graph, seg)?.speedKmh ?? 0;
	// why: track already slower keeps its own limit, where RailOS would raise it.
	const limit = slowsTrains(graph, state, seg.node)
		? Math.min(booked, FAILED_LIMIT_KMH)
		: booked;
	return limit / 3.6;
}

/** why: the look-ahead has to cover the braking distance from the train's current speed. */
function horizon(train: Train): number {
	const v = Math.max(train.speed, effectiveMaxSpeed(train));
	return (v * v) / (2 * planningBrake(train)) + train.lengthM;
}

export const locationOf = (graph: RailGraph, seg: Seg | null): string | null =>
	seg ? nodeOf(graph, seg.node).location : null;

/** why: what a train goes by as it looks ahead, gathered once for the whole look. */
interface Outlook {
	graph: RailGraph;
	state: SimState;
	train: Train;
	/** why: the track every other train holds. */
	others: ReadonlyMap<number, number>;
	stopAt: string | null;
	allowedRedSignalNode: number | null;
}

function outlookOf(
	graph: RailGraph,
	state: SimState,
	train: Train,
	stopAt: string | null,
): Outlook {
	return {
		graph,
		state,
		train,
		others: trainKeys(
			graph,
			state.trains.filter((t) => t !== train),
		),
		stopAt,
		allowedRedSignalNode:
			train.control.mode === "signaller"
				? train.control.allowedRedSignalNode
				: clearedCallOnNode(graph, state, train),
	};
}

export function isRedAgainst(
	{
		graph,
		state,
		allowedRedSignalNode,
	}: Pick<Outlook, "graph" | "state" | "allowedRedSignalNode">,
	seg: Seg,
): boolean {
	return (
		isFacingSignal(graph, seg) &&
		state.aspects[seg.node] === 0 &&
		seg.node !== allowedRedSignalNode
	);
}

const trainOn = ({ graph, others }: Outlook, seg: Seg): boolean =>
	others.has(occKeyOf(graph, seg));

/** why: as far as the next signal, whatever it shows, because beyond it the signal does the protecting. */
function clearToNextSignal(outlook: Outlook): boolean {
	const { graph, state, train } = outlook;
	let seg = nextSeg(graph, state.lies, front(train));
	for (let i = 0; seg && i < graph.nodes.length; i++) {
		if (trainOn(outlook, seg)) return false;
		if (isFacingSignal(graph, seg)) return true;
		seg = nextSeg(graph, state.lies, seg);
	}
	return true;
}

/**
 * why: a train standing right behind another does not start into it. Once held
 * it waits for the line to be clear as far as the next signal, or it would set
 * off as soon as the one ahead moved a cell and run into the back of it.
 */
function isHeldBehindTrain(outlook: Outlook): boolean {
	const { graph, state, train } = outlook;
	if (train.control.mode !== "timetable") return false;
	if (train.speed > 0) return false;
	const next = nextSeg(graph, state.lies, front(train));
	if (!next || isRedAgainst(outlook, next)) return false;
	return (
		trainOn(outlook, next) ||
		(train.wait === "train" && !clearToNextSignal(outlook))
	);
}

/** why: a train due to leave a platform asks this first, so it is not logged as gone while it cannot move. */
export function heldBehindTrain(
	graph: RailGraph,
	state: SimState,
	train: Train,
): boolean {
	return isHeldBehindTrain(outlookOf(graph, state, train, null));
}

function lookAhead(outlook: Outlook): Ahead {
	const { graph, state, train } = outlook;
	let seg = front(train);
	let dist = segLength(graph, seg) - train.frontM;
	let limit = Math.min(
		effectiveMaxSpeed(train),
		...train.segs.map((s) => speedLimit(graph, state, s)),
	);
	const bp = planningBrake(train);
	const reach = horizon(train);
	if (isHeldBehindTrain(outlook)) {
		return { authority: 0, reason: "train", limit };
	}
	while (dist < reach) {
		const next = nextSeg(graph, state.lies, seg);
		const reason = stopReason(outlook, seg, next);
		if (reason) return { authority: Math.max(0, dist), reason, limit };
		if (!next) break;
		const lim = speedLimit(graph, state, next);
		limit = Math.min(limit, Math.sqrt(lim * lim + 2 * bp * dist));
		dist += segLength(graph, next);
		seg = next;
	}
	return { authority: Number.POSITIVE_INFINITY, reason: null, limit };
}

/** why: `next` null means the train is leaving the railway, which is not itself a reason to stop. */
function stopReason(outlook: Outlook, seg: Seg, next: Seg | null): WaitReason {
	const { graph, train, stopAt } = outlook;
	const dueHere = stopAt !== null && locationOf(graph, seg) === stopAt;
	if (dueHere && locationOf(graph, next) !== stopAt) return "station";
	if (!next) return leavesMap(graph, seg) ? null : "buffers";
	if (isRedAgainst(outlook, next)) return "signal";
	// why: RailOS trains stop behind another only at a platform they are due to call at, or when the signaller drives them. Anywhere else, only a signal keeps them apart.
	const looksOut = dueHere || train.control.mode === "signaller";
	return looksOut && trainOn(outlook, next) ? "train" : null;
}

function nextSpeed(
	graph: RailGraph,
	train: Train,
	ahead: Ahead,
	dt: number,
): number {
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
	if (!hasPower(train)) return Math.min(target, coastedSpeed(graph, train, dt));
	return Math.min(target, poweredSpeed(train, dt));
}

/** why: RailOS puts constant power into a train with no limit for grip, and its timetables count on that. Worked out from energy, as power over speed has no answer at rest. */
function poweredSpeed(train: Train, dt: number): number {
	const energyPerKg = (train.powerW * POWER_AT_RAIL * dt) / train.massKg;
	return Math.sqrt(train.speed ** 2 + 2 * energyPerKg);
}

/** why: a train coming in or going out keeps its speed, as in RailOS, so it never stands half off the railway. */
function coastedSpeed(graph: RailGraph, train: Train, dt: number): number {
	if (nodeOf(graph, front(train).node).kind === "exit") return train.speed;
	return Math.max(0, train.speed - COASTING_BRAKE * dt);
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

/**
 * why: RailOS stops a train dead only at a platform it is due to call at, and
 * at the end of a step the signaller ordered. Anything else that it is too
 * fast to stop for, it runs into.
 */
function stopsDead(train: Train, reason: WaitReason): boolean {
	if (reason === "train") return train.control.mode === "timetable";
	return reason === "station" || reason === "signaller";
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
	if (!hasPower(train)) train.wait = "power";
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
		(canStopAtBoundary(train, ahead.authority) ||
			stopsDead(train, ahead.reason));
	if (reachesStop) {
		return stopTrainAtBoundary(train, ahead, wasMoving, isStopping, events);
	}
	if (move > 0) {
		train.status = "running";
		train.wait = null;
	} else if (!hasPower(train)) {
		if (wasMoving) events.push({ type: "stopped", train, reason: "power" });
		train.status = "waiting";
		train.wait = "power";
	} else if (isStopping && train.speed === 0) {
		train.status = "waiting";
		train.wait =
			ahead.authority <= 1.0 && ahead.reason !== null
				? ahead.reason
				: "signaller";
	}
	return move;
}

/** why: a step ends once it is within reach of the end of the cell, and a train left just short of it covers three cells, so it would reverse into the wrong one. */
function moveOfStep({ control }: Train, move: number): number {
	if (control.mode !== "signaller" || control.order.kind !== "step") {
		return move;
	}
	const { remainingM } = control.order;
	return remainingM - move <= SNAP_M ? remainingM : move;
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

	const ahead = applySignallerOrder(
		train,
		lookAhead(outlookOf(graph, state, train, stopAt)),
	);
	const isStopping =
		train.control.mode === "signaller" && train.control.order.kind === "stop";

	const wasMoving = train.speed > 0;
	train.speed = nextSpeed(graph, train, ahead, dt);
	const settled = settleTrainMotion(
		train,
		ahead,
		train.speed * dt,
		wasMoving,
		isStopping,
		events,
	);
	const move = moveOfStep(train, settled);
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
	// why: asked of each train in turn, because one may be clearing a crossed corner as another reaches it, and both are hit.
	const others = state.trains.filter(
		(t) => t !== train && segsOccupied(graph, [t], [next]),
	);
	if (others.length > 0) events.push({ type: "crash", train, others });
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
		// why: only once the whole cell is behind the front, as in RailOS, so a train that stops at its end has not derailed yet.
		if (liesAgainst(graph, state.lies, current)) {
			train.frontM = len;
			events.push({ type: "derailed", train, seg: current });
			return;
		}
		const next = nextSeg(graph, state.lies, current);
		if (!next) {
			train.frontM = len;
			if (train.speed > BUFFER_SPEED_MS) {
				events.push({ type: "bufferCrash", train, seg: current });
			}
			return;
		}
		train.frontM -= len;
		train.segs.push(next);
		const calledOn = train.allowedCallOnNode === next.node;
		events.push({ type: "entered", train, seg: next, from: current, calledOn });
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
	}
}

export function safeEntrySpeed(
	graph: RailGraph,
	state: SimState,
	train: Train,
): number {
	const ahead = lookAhead(outlookOf(graph, state, train, null));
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
