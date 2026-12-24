/**
 * why: a route starts on its entry signal's cell and stops short of the end
 * signal, so two routes never share a rail. An automatic route may not pass
 * over a level crossing: the barriers must come down for each train, which
 * only a route set for that train does.
 */

import type { Cell } from "../railway/timetable/types";
import type { Rail } from "../railway/track/track-data";
import { MinHeap } from "../util/min-heap";
import { crossingChanging, isMoving, lowerCrossingsOn } from "./crossings";
import { failsNow, hasFailed, recordFailure, signalFails } from "./failures";
import {
	diagonalKeysOf,
	endsAtBuffers,
	type GraphNode,
	isFacingSignal,
	LINKS_PER_NODE,
	leavesMap,
	type NodeId,
	nodeAt,
	nodeOf,
	occKeyOf,
	pathOf,
	placeName,
	type RailGraph,
	type Seg,
	type Step,
	stepFrom,
} from "./graph";
import {
	followSeg,
	fouledKey,
	heldBy,
	holderOf,
	liesAgainst,
	nextSeg,
	pathsFrom,
	routeKeys,
	sameSeg,
	trainKeys,
} from "./occupancy";
import { heldMessage, isLocked, LOCKED_MESSAGE, routeInto } from "./routeLock";
import type { RunnerContext } from "./timetable";
import type { CommandResult, Route, RouteKind, SimState, Train } from "./types";

/** why: timetable seconds a route spends setting before it locks the rails. Below ×1 it is shortened to keep the real time, as in RailOS. */
const SIGNALS_DELAY = 0.5;
/** why: moving points take longer to set than signals alone. */
const POINTS_DELAY = 2.5;
/** why: a loop must not search forever. Past this many segments the route is refused. */
const SEARCH_LIMIT = 20000;

type RouteFound =
	| { ok: true; segs: Seg[]; lies: [NodeId, number][] }
	| { ok: false; message: string };

const failed = (message: string): { ok: false; message: string } => ({
	ok: false,
	message,
});

const announced = (message: string): CommandResult => ({
	...failed(message),
	announced: true,
});

export const followsPreferred = (kind: RouteKind): boolean =>
	kind !== "unrestricted";

export const isJunction = (node: GraphNode): boolean =>
	node.kind === "switch" ||
	node.kind === "crossover" ||
	node.kind === "flyover";

const prefers = (
	node: GraphNode,
	seg: { entry: number; exit: number },
): boolean =>
	node.preferred.some((p) => p.entry === seg.entry && p.exit === seg.exit);

/**
 * why: signals start facing the way they protect, buffers and exits start
 * heading into the railway, and an unrestricted route may start either way
 * on a plain cell. A string result is the reason it may not start here.
 */
function startSegs(node: GraphNode, kind: RouteKind): [Seg, ...Seg[]] | string {
	if (node.crossing !== null)
		return "A route cannot start on a level crossing.";
	if (followsPreferred(kind)) {
		if (node.signalExit !== null) {
			const seg = node.paths.find((p) => p.exit === node.signalExit);
			if (!seg || !prefers(node, seg)) {
				return "That signal does not face along a preferred direction.";
			}
			return [{ node: node.id, entry: seg.entry, exit: seg.exit }];
		}
		if (node.deadEnd === null || node.kind === "linked") {
			return "A route must start at a signal, buffers or an exit.";
		}
		if (kind === "auto" && node.kind === "buffer") {
			return "An automatic signals route cannot start at buffers.";
		}
		const dead = node.deadEnd;
		return [{ node: node.id, entry: dead, exit: 8 - dead }];
	}
	if (isJunction(node)) return "A route cannot start on points or a crossing.";
	return throughSegs(node);
}

function throughSegs(node: GraphNode): [Seg, ...Seg[]] | string {
	const [first, ...rest] = node.paths.map((p) => ({
		node: node.id,
		entry: p.entry,
		exit: p.exit,
	}));
	return first ? [first, ...rest] : "There is no way through that track.";
}

export function checkRouteStart(
	graph: RailGraph,
	state: SimState,
	at: Cell,
	kind: RouteKind,
): CommandResult {
	const id = nodeAt(graph, at);
	if (id === null) return failed("There is no track there.");
	const starts = startSegs(nodeOf(graph, id), kind);
	if (typeof starts === "string") return failed(starts);
	const blocked = blockedReason(graph, state, starts[0]);
	return blocked ? failed(blocked) : { ok: true };
}

function blockedReason(
	graph: RailGraph,
	state: SimState,
	seg: Seg,
): string | null {
	const key = occKeyOf(graph, seg);
	const trains = trainKeys(graph, state.trains);
	const routes = routeKeys(graph, state);
	if (trains.has(key)) return "There is a train in the way.";
	if (routes.has(key)) {
		return heldMessage(
			state,
			routes.get(key),
			"There is already a route there.",
		);
	}
	if (fouledKey(graph, trains, seg) !== undefined)
		return "There is a train on the track that crosses there.";
	if (fouledKey(graph, routes, seg) !== undefined) {
		return heldMessage(
			state,
			holderOf(graph, routes, seg),
			"There is a route over the track that crosses there.",
		);
	}
	return null;
}

interface SearchNode {
	seg: Seg;
	parent: SearchNode | null;
	/** why: how many via points the route has passed, so it must reach them in order. */
	leg: number;
}

function arrival(
	graph: RailGraph,
	kind: RouteKind,
	seg: Seg,
	end: NodeId,
): "include" | "before" | null {
	if (seg.node !== end) return null;
	if (isFacingSignal(graph, seg)) return "before";
	const node = nodeOf(graph, seg.node);
	if (!followsPreferred(kind)) return isJunction(node) ? null : "include";
	if (leavesMap(graph, seg)) return "include";
	if (endsAtBuffers(graph, seg)) return kind === "auto" ? null : "include";
	return null;
}

function unwind(found: SearchNode | null): Seg[] {
	const segs: Seg[] = [];
	for (let n = found; n; n = n.parent) segs.push(n.seg);
	return segs.reverse();
}

/**
 * why: each step must be free of trains, other routes and, as in RailOS,
 * crossings whose barriers are moving. Preferred routes follow preferred
 * directions and stop short of the end signal, so the next route can start on
 * it.
 */
function findRoute(
	graph: RailGraph,
	state: SimState,
	from: Cell,
	to: Cell,
	via: readonly Cell[],
	kind: RouteKind,
): RouteFound {
	const startId = nodeAt(graph, from);
	const endId = nodeAt(graph, to);
	if (startId === null || endId === null)
		return failed("There is no track there.");
	if (startId === endId) return failed("A route must end somewhere else.");
	if (nodeOf(graph, endId).crossing !== null)
		return failed("A route cannot end on a level crossing.");
	const vias = viaNodes(graph, via, startId, endId);
	if (typeof vias === "string") return failed(vias);
	const starts = startSegs(nodeOf(graph, startId), kind);
	if (typeof starts === "string") return failed(starts);

	const held: Held = {
		trains: trainKeys(graph, state.trains),
		routes: routeKeys(graph, state),
	};
	const unheld = (seg: Seg): boolean =>
		holderOf(graph, held.trains, seg) === undefined &&
		holderOf(graph, held.routes, seg) === undefined;
	const free = (seg: Seg): boolean =>
		unheld(seg) && !crossingChanging(graph, state, [seg]);

	const open = starts.filter(unheld);
	if (open.length === 0) {
		return failed(blockedReason(graph, state, starts[0]) ?? "");
	}
	const goal = { end: endId, vias };
	const ignoringFailures: Find = (mayUse, overCrossings) =>
		search(graph, state.lies, kind, open, goal, mayUse, overCrossings);
	// why: failed points cannot move, so every search but the one that asks about them goes by how they lie.
	const find: Find = (mayUse, overCrossings) =>
		ignoringFailures(
			(seg) => mayUse(seg) && !stuckAgainst(graph, state, seg),
			overCrossings,
		);
	const segs = find(free);
	if (segs) return withLies(graph, state, segs);
	if (state.failures.length > 0 && ignoringFailures(free)) {
		return failed("Points on that route have failed.");
	}
	return failed(
		(kind === "auto" && find(unheld, true)
			? "An automatic signals route cannot pass over a level crossing."
			: heldReason(graph, state, held, find, unheld)) ??
			noRouteReason(kind, vias.length > 0),
	);
}

function stuckAgainst(graph: RailGraph, state: SimState, seg: Seg): boolean {
	return hasFailed(state, seg.node) && liesAgainst(graph, state.lies, seg);
}

interface Held {
	trains: ReadonlyMap<number, number>;
	routes: ReadonlyMap<number, Route>;
}

type Find = (
	mayUse: (seg: Seg) => boolean,
	overCrossings?: boolean,
) => Seg[] | null;

/** why: searches again with one kind of obstacle let through at a time, so the refusal names the one in the way. Null when none of them is. */
function heldReason(
	graph: RailGraph,
	state: SimState,
	{ trains, routes }: Held,
	find: Find,
	unheld: (seg: Seg) => boolean,
): string | null {
	if (state.crossings.some(isMoving) && find(unheld)) {
		return "A level crossing on that route is still moving. Try again when its barriers stop.";
	}
	const ignoringLocks = (seg: Seg): boolean => {
		const holder = holderOf(graph, routes, seg);
		return (
			holderOf(graph, trains, seg) === undefined &&
			(holder === undefined || isLocked(state, holder))
		);
	};
	if (state.lockedRoutes.length > 0 && find(ignoringLocks)) {
		return LOCKED_MESSAGE;
	}
	const cellFree = (seg: Seg): boolean => {
		const key = occKeyOf(graph, seg);
		return !trains.has(key) && !routes.has(key);
	};
	return find(cellFree)
		? "That route crosses track held by another route or a train."
		: null;
}

function noRouteReason(kind: RouteKind, hasVias: boolean): string {
	if (hasVias) {
		return followsPreferred(kind)
			? "No route through those via points: it must follow preferred directions through each in turn."
			: "No route through those via points without running over the same track twice.";
	}
	return followsPreferred(kind)
		? "No route that way: it must follow preferred directions to a signal, buffers or an exit."
		: "No route between those two places.";
}

/** why: a string result is the reason the via points cannot steer a route. */
function viaNodes(
	graph: RailGraph,
	via: readonly Cell[],
	start: NodeId,
	end: NodeId,
): NodeId[] | string {
	const ids: NodeId[] = [];
	for (const cell of via) {
		const id = nodeAt(graph, cell);
		if (id === null) return "There is no track at that via point.";
		if (id === start || id === end || ids.includes(id)) {
			return "Each via point must be a different track from the start, the end and each other.";
		}
		ids.push(id);
	}
	return ids;
}

/** why: the route must pass every via point, in order, before it may reach the end. */
interface Goal {
	end: NodeId;
	vias: readonly NodeId[];
}

/**
 * why: compared in this order, so the shortest route wins, then the
 * straightest, then the one that moves fewest points. The order keeps the
 * search deterministic.
 */
type Cost = readonly [lengthM: number, diverging: number, moves: number];

const cheaper = (a: Cost, b: Cost): boolean =>
	a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2];

function segCost(graph: RailGraph, lies: readonly number[], seg: Seg): Cost {
	const node = nodeOf(graph, seg.node);
	const path = pathOf(graph, seg);
	// why: a cell with no length set still costs a metre, so a zero-length cell is not free to run over.
	const length = Math.max(path?.lengthM ?? 0, 1);
	if (node.kind !== "switch" || !path || path.rail < 0) return [length, 0, 0];
	const diverging = node.rails[path.rail]?.secondary ? 1 : 0;
	return [length, diverging, lies[seg.node] === path.rail ? 0 : 1];
}

const plus = (a: Cost, b: Cost): Cost => [
	a[0] + b[0],
	a[1] + b[1],
	a[2] + b[2],
];

interface Candidate {
	at: SearchNode;
	cost: Cost;
	done: boolean;
}

/**
 * why: a route counts as found only when it is the cheapest left, so a longer
 * one that arrives first does not win. `overCrossings` asks whether crossings
 * are all that stop an automatic route.
 */
function search(
	graph: RailGraph,
	lies: readonly number[],
	kind: RouteKind,
	starts: Seg[],
	goal: Goal,
	free: (seg: Seg) => boolean,
	overCrossings = false,
): Seg[] | null {
	// why: the exit is part of the key. Facing points have two legs from one node and entry. The leg is too, so a route may pass a cell again only on a later leg.
	const key = (at: SearchNode): number =>
		((at.seg.node * LINKS_PER_NODE + at.seg.entry) * LINKS_PER_NODE +
			at.seg.exit) *
			(goal.vias.length + 1) +
		at.leg;
	const queue = new MinHeap<Candidate>((a, b) => cheaper(a.cost, b.cost));
	const best = new Map<number, Cost>();
	const settled = new Set<number>();
	const offer = (at: SearchNode, cost: Cost, done = false): void => {
		if (!done) {
			const k = key(at);
			const known = best.get(k);
			if (settled.has(k) || (known && !cheaper(cost, known))) return;
			best.set(k, cost);
		}
		queue.push({ at, cost, done });
	};
	for (const seg of starts)
		offer({ seg, parent: null, leg: 0 }, segCost(graph, lies, seg));

	let looked = 0;
	for (
		let next = queue.pop();
		next && looked < SEARCH_LIMIT;
		next = queue.pop()
	) {
		looked += 1;
		if (next.done) return unwind(next.at);
		const k = key(next.at);
		if (settled.has(k)) continue;
		settled.add(k);
		expand(graph, lies, kind, next, goal, free, offer, overCrossings);
	}
	return null;
}

function expand(
	graph: RailGraph,
	lies: readonly number[],
	kind: RouteKind,
	current: Candidate,
	goal: Goal,
	free: (seg: Seg) => boolean,
	offer: (at: SearchNode, cost: Cost, done?: boolean) => void,
	overCrossings: boolean,
): void {
	const step = stepFrom(graph, current.at.seg.node, current.at.seg.exit);
	if (!step) return;
	for (const path of pathsFrom(graph, step.node, step.entry)) {
		const seg = { node: step.node, entry: path.entry, exit: path.exit };
		const passed = legAfter(graph, goal, current.at, seg);
		if (passed === null) continue;
		const reached = arrival(graph, kind, seg, goal.end);
		if (reached === "before") {
			offer(current.at, current.cost, true);
			continue;
		}
		const cost = plus(current.cost, segCost(graph, lies, seg));
		const at = { seg, parent: current.at, leg: passed };
		if (reached === "include" && free(seg)) offer(at, cost, true);
		else if (canExtend(graph, kind, seg, overCrossings) && free(seg)) {
			offer(at, cost);
		}
	}
}

/**
 * why: null when the step may not be taken: it reaches the end before every
 * via point is passed, or runs over a rail the route already holds.
 */
function legAfter(
	graph: RailGraph,
	goal: Goal,
	from: SearchNode,
	seg: Seg,
): number | null {
	if (goal.vias.length === 0) return 0;
	const passed = seg.node === goal.vias[from.leg] ? from.leg + 1 : from.leg;
	if (passed < goal.vias.length && seg.node === goal.end) return null;
	return runsOver(graph, from, seg) ? null : passed;
}

/** why: legs between via points may cross, but one route cannot lock the same rail twice. */
function runsOver(graph: RailGraph, from: SearchNode, seg: Seg): boolean {
	const key = occKeyOf(graph, seg);
	for (let n: SearchNode | null = from; n; n = n.parent) {
		if (occKeyOf(graph, n.seg) === key) return true;
	}
	return false;
}

function canExtend(
	graph: RailGraph,
	kind: RouteKind,
	seg: Seg,
	overCrossings: boolean,
): boolean {
	if (!followsPreferred(kind)) return true;
	const node = nodeOf(graph, seg.node);
	if (kind === "auto" && node.crossing !== null && !overCrossings) {
		return false;
	}
	return prefers(node, seg);
}

function withLies(graph: RailGraph, state: SimState, segs: Seg[]): RouteFound {
	const lies: [NodeId, number][] = [];
	for (const seg of segs) {
		if (nodeOf(graph, seg.node).kind !== "switch") continue;
		const rail = pathOf(graph, seg)?.rail ?? -1;
		if (rail >= 0 && state.lies[seg.node] !== rail) lies.push([seg.node, rail]);
	}
	return { ok: true, segs, lies };
}

/**
 * why: RailOS rolls from the far end back and passes over the last signal it
 * finds, which does not change. Where a route ends at a signal that is the end
 * one, which our routes stop short of.
 */
function signalsAlongFail(
	ctx: RunnerContext,
	segs: readonly Seg[],
	to: Cell,
): string | null {
	const { graph } = ctx;
	const signals = segs.filter((seg) => isFacingSignal(graph, seg)).reverse();
	const stopsShort = segs.at(-1)?.node !== nodeAt(graph, to);
	for (const { node } of stopsShort ? signals : signals.slice(1)) {
		const message = signalFails(ctx, node);
		if (message) return message;
	}
	return null;
}

/** why: rolled just before points move, so a refused click can never break them. The message, or null when they still work. */
function pointsFail(
	ctx: RunnerContext,
	id: NodeId,
	when: string,
): string | null {
	if (!failsNow(ctx, "points")) return null;
	const message = `Points at ${placeName(nodeOf(ctx.graph, id))} failed ${when}.`;
	recordFailure(ctx, id, message);
	return message;
}

/**
 * why: outside prestart the route stays pending for the setting delay, longer
 * when points must move, so a train can still be refused if it occupies the
 * rails before the route locks.
 */
export function setRoute(
	ctx: RunnerContext,
	from: Cell,
	to: Cell,
	kind: RouteKind,
	via: readonly Cell[] = [],
): CommandResult {
	const { graph, state } = ctx;
	if (state.run === "paused")
		return failed("Routes cannot be set while paused.");
	if (state.pending)
		return failed("Wait for the last route to finish setting.");
	const found = findRoute(graph, state, from, to, via, kind);
	if (!found.ok) return found;
	const signalFailure = signalsAlongFail(ctx, found.segs, to);
	if (signalFailure) return announced(signalFailure);
	for (const [node] of found.lies) {
		const message = pointsFail(ctx, node, "during route setting");
		if (message) return announced(message);
	}
	const route: Route = {
		id: `R${state.nextRouteId++}`,
		kind,
		segs: found.segs,
	};
	const delay =
		state.run === "prestart"
			? 0
			: found.lies.length > 0
				? POINTS_DELAY
				: SIGNALS_DELAY;
	state.pending = {
		route,
		commitAt: state.time + delay * Math.min(1, state.speed),
		lies: found.lies,
	};
	if (delay === 0) commitPendingRoute(graph, state);
	return { ok: true };
}

/** why: a train that occupied the rails while the route was setting abandons it, as RailOS does. */
export function commitPendingRoute(graph: RailGraph, state: SimState): void {
	const pending = state.pending;
	if (!pending || state.time + 1e-9 < pending.commitAt) return;
	state.pending = null;
	const trains = trainKeys(graph, state.trains);
	if (
		pending.route.segs.some((seg) => holderOf(graph, trains, seg) !== undefined)
	)
		return;
	for (const [node, rail] of pending.lies) state.lies[node] = rail;
	state.routes.push(pending.route);
	lowerCrossingsOn(graph, state, pending.route);
}

/**
 * why: only sections with no choice are set. Points, a crossing, a diagonal
 * that another crosses, buffers, an unpaired linked track, or track preferred
 * both ways would lock out other traffic, so those stay for the signaller. Nothing moves, so they set at once.
 */
export function setAllAutoRoutes(
	graph: RailGraph,
	state: SimState,
): CommandResult {
	if (state.run === "paused")
		return failed("Routes cannot be set while paused.");
	const taken = new Set<number>([
		...trainKeys(graph, state.trains).keys(),
		...routeKeys(graph, state).keys(),
	]);
	const free = (seg: Seg): boolean => !taken.has(occKeyOf(graph, seg));
	let set = 0;
	for (const node of graph.nodes) {
		const starts = startSegs(node, "auto");
		if (typeof starts === "string") continue;
		const segs = plainAutoRoute(graph, starts[0], free);
		if (!segs) continue;
		for (const seg of segs) taken.add(occKeyOf(graph, seg));
		state.routes.push({ id: `R${state.nextRouteId++}`, kind: "auto", segs });
		set++;
	}
	if (set === 0) return failed("No automatic routes left to set.");
	return {
		ok: true,
		message: `Set ${set} automatic route${set === 1 ? "" : "s"}.`,
	};
}

const needsChoosing = (node: GraphNode): boolean =>
	node.kind === "switch" || node.kind === "crossover";

const twoWay = (node: GraphNode, seg: Seg): boolean =>
	prefers(node, { entry: seg.exit, exit: seg.entry });

function plainSeg(
	graph: RailGraph,
	seg: Seg,
	free: (s: Seg) => boolean,
): boolean {
	const node = nodeOf(graph, seg.node);
	return (
		!needsChoosing(node) &&
		node.crossing === null &&
		diagonalKeysOf(graph, seg).length === 0 &&
		prefers(node, seg) &&
		!twoWay(node, seg) &&
		free(seg)
	);
}

/** why: null when the preferred ways are none or more than one, so an automatic route is not guessing. */
function soleWayOn(graph: RailGraph, step: Step): Seg | null {
	const ways = pathsFrom(graph, step.node, step.entry).filter((p) =>
		prefers(nodeOf(graph, step.node), p),
	);
	const [way] = ways;
	if (ways.length !== 1 || !way) return null;
	return { node: step.node, entry: way.entry, exit: way.exit };
}

/** why: null unless the section is plain all the way, so a doubtful section is left unset. */
function plainAutoRoute(
	graph: RailGraph,
	start: Seg,
	free: (seg: Seg) => boolean,
): Seg[] | null {
	if (!plainSeg(graph, start, free)) return null;
	const segs = [start];
	const seen = new Set<NodeId>([start.node]);
	for (let current = start; segs.length < SEARCH_LIMIT; ) {
		if (leavesMap(graph, current)) return segs;
		if (endsAtBuffers(graph, current)) return null;
		const step = stepFrom(graph, current.node, current.exit);
		if (!step) return null;
		const next = soleWayOn(graph, step);
		if (!next) return null;
		if (isFacingSignal(graph, next)) return segs;
		if (seen.has(next.node) || !plainSeg(graph, next, free)) return null;
		seen.add(next.node);
		segs.push(next);
		current = next;
	}
	return null;
}

/** why: turned half round, one end of a crossover lands on the other. */
const isHalfTurnOf = (a: Rail, b: Rail): boolean =>
	[8 - b.a, 8 - b.b].every((link) => link === a.a || link === a.b);

/**
 * why: the points whose diverging leg meets this one's. RailOS counts only a
 * true crossover, between two parallel straight tracks, so points that split
 * two ways, or two legs that merely meet, are not one.
 */
function otherEndOfCrossover(
	graph: RailGraph,
	node: GraphNode,
): GraphNode | null {
	const through = node.rails.find((r) => !r.secondary);
	const leg = node.rails.find((r) => r.secondary);
	if (!through || !leg || through.a + through.b !== 8) return null;
	const end = leg.a === through.a || leg.a === through.b ? leg.b : leg.a;
	const step = stepFrom(graph, node.id, end);
	const other = step ? nodeOf(graph, step.node) : null;
	if (other?.kind !== "switch") return null;
	const matches = other.rails.every((rail) =>
		isHalfTurnOf(rail.secondary ? leg : through, rail),
	);
	return matches ? other : null;
}

const isDiverging = (state: SimState, node: GraphNode): boolean =>
	node.rails[state.lies[node.id] ?? -1]?.secondary === true;

/**
 * why: a click on one end of a crossover throws both, as in RailOS, unless
 * they already lie differently. Then it throws only the one clicked, which is
 * how the signaller brings them back together.
 */
function pointsThrownWith(
	graph: RailGraph,
	state: SimState,
	node: GraphNode,
): GraphNode[] {
	const other = otherEndOfCrossover(graph, node);
	return other && isDiverging(state, other) === isDiverging(state, node)
		? [node, other]
		: [node];
}

/** why: `clicked` is false for the other end of a crossover, so the refusal says which points are in the way. */
function heldPoints(
	graph: RailGraph,
	state: SimState,
	points: GraphNode,
	clicked: boolean,
): string | null {
	const [key = -1] = points.occKeys;
	if (trainKeys(graph, state.trains).has(key)) {
		return clicked
			? "A train is on those points."
			: "A train is on the other end of that crossover.";
	}
	const held = routeKeys(graph, state).get(key);
	if (!held) return null;
	return heldMessage(
		state,
		held,
		clicked
			? "Those points are locked by a route."
			: "The other end of that crossover is locked by a route.",
	);
}

export function togglePoints(ctx: RunnerContext, at: Cell): CommandResult {
	const { graph, state } = ctx;
	const id = nodeAt(graph, at);
	const node = id === null ? null : nodeOf(graph, id);
	if (node?.kind !== "switch") return failed("Those are not points.");
	const thrown = pointsThrownWith(graph, state, node);
	for (const points of thrown) {
		const problem = heldPoints(graph, state, points, points === node);
		if (problem) return failed(problem);
	}
	if (state.run === "paused")
		return failed("Points cannot be moved while paused.");
	if (hasFailed(state, node.id))
		return failed("Points failed, unable to change.");
	const moving = thrown.filter(({ id }) => !hasFailed(state, id));
	// why: both ends roll before either moves, as both may fail at once.
	const [message] = moving.flatMap(
		({ id }) =>
			pointsFail(ctx, id, "during an attempt to change manually") ?? [],
	);
	if (message) return announced(message);
	for (const { id } of moving) state.lies[id] = 1 - (state.lies[id] ?? 0);
	return { ok: true };
}

/**
 * why: RailOS takes a route away under a train as its front runs onto each
 * cell, so a route starts just ahead of its train and what is left of it can
 * still be cancelled. The train holds the cells it is on by itself. Automatic
 * routes stay set, and their signals step back up behind the train.
 */
export function releaseUpTo(state: SimState, seg: Seg): void {
	shortenRoutes(state, (route) => {
		const i = route.segs.findIndex((s) => sameSeg(s, seg));
		return i + 1;
	});
}

/** why: a locked route gives way under a train as a set one does. `by` says how many cells go from its start. */
function shortenRoutes(state: SimState, by: (route: Route) => number): void {
	const remains = (route: Route): boolean => {
		if (route.kind === "auto") return true;
		route.segs.splice(0, by(route));
		return route.segs.length > 0;
	};
	state.routes = state.routes.filter(remains);
	state.lockedRoutes = state.lockedRoutes.filter((l) => remains(l.route));
}

/** why: a train that appears on a route, instead of running onto it, takes the route away under it all at once. */
export function releaseUnder(state: SimState, train: Train): void {
	for (const seg of train.segs) releaseUpTo(state, seg);
}

/**
 * why: a train that turns round will never use the rest of its route, which
 * starts just ahead of it. RailOS removes that up to the next signal. A route
 * that starts at a signal was not this train's yet, so it stays.
 */
export function releaseOnReversal(
	graph: RailGraph,
	state: SimState,
	train: Train,
): void {
	const front = train.segs.at(-1);
	const ahead = front ? nextSeg(graph, state.lies, front) : null;
	if (!ahead) return;
	shortenRoutes(state, ({ segs }) => {
		const [first] = segs;
		if (!first || !sameSeg(first, ahead)) return 0;
		const signal = segs.findIndex((s) => isFacingSignal(graph, s));
		return signal < 0 ? segs.length : signal;
	});
}

/**
 * why: RailOS keeps the wait for a train to run clear beyond an exit with the
 * automatic route it left by, so it goes when any of that route does. A route
 * set there again starts clear.
 */
export function forgetDeparture(state: SimState, route: Route): void {
	const exit = route.segs.at(-1)?.node;
	if (route.kind !== "auto") return;
	state.departures = state.departures.filter((d) => d.exit !== exit);
}

function dropRoutes(state: SimState, gone: readonly Route[]): void {
	state.routes = state.routes.filter((r) => !gone.includes(r));
	state.lockedRoutes = state.lockedRoutes.filter(
		(l) => !gone.includes(l.route),
	);
	for (const route of gone) forgetDeparture(state, route);
}

const heldRoutes = (state: SimState): Route[] => [
	...state.routes,
	...state.lockedRoutes.map((l) => l.route),
];

/**
 * why: RailOS cancels a route, set or locked, that is entered from the wrong
 * end, or from anywhere but its start. An automatic route entered the right
 * way is left set.
 */
export function cancelOnWrongEntry(
	graph: RailGraph,
	state: SimState,
	seg: Seg,
	from: Seg | null,
): Route | null {
	const key = occKeyOf(graph, seg);
	for (const route of heldRoutes(state)) {
		const i = route.segs.findIndex((s) => occKeyOf(graph, s) === key);
		const here = route.segs[i];
		if (!here) continue;
		const before = route.segs[i - 1];
		const rightWay = sameSeg(here, seg);
		const inOrder =
			before === undefined || (from !== null && sameSeg(before, from));
		if (rightWay && inOrder) return null;
		if (route.kind === "auto" && rightWay) return null;
		dropRoutes(state, [route]);
		return route;
	}
	return null;
}

/**
 * why: a train on one diagonal closes the one that crosses it, so a route over
 * that cannot stand. The train's own route may cross itself, and is kept.
 */
export function cancelFouledRoutes(
	graph: RailGraph,
	state: SimState,
	seg: Seg,
): boolean {
	if (diagonalKeysOf(graph, seg).length === 0) return false;
	const key = occKeyOf(graph, seg);
	const fouled = heldRoutes(state).filter((route) => {
		const held = heldBy(graph, route.segs);
		return !held.has(key) && fouledKey(graph, held, seg) !== undefined;
	});
	dropRoutes(state, fouled);
	return fouled.length > 0;
}

export function beyondRoute(
	graph: RailGraph,
	state: SimState,
	route: Route,
): Seg | null {
	const last = route.segs.at(-1);
	const step = last ? stepFrom(graph, last.node, last.exit) : null;
	return step ? followSeg(graph, state.lies, step) : null;
}

/**
 * why: RailOS drops a route once one cell of it is left, so the last points a
 * train is about to reach can be used again. RailOS counts a signal that the
 * route stops short of, and runs routes set end to end together as one, so a
 * cell that leads to a signal or joins another route stays. So does one on a
 * crossing, because its barriers would rise in front of the train.
 */
export function dropSingleCells(graph: RailGraph, state: SimState): void {
	if (state.pending || !state.routes.some((r) => r.segs.length === 1)) return;
	const starts = new Set(state.routes.map((r) => r.segs[0]?.node));
	const stays = (route: Route): boolean => {
		const [only, more] = route.segs;
		if (!only || more) return true;
		const next = beyondRoute(graph, state, route);
		return (
			nodeOf(graph, only.node).crossing !== null ||
			(next !== null &&
				(isFacingSignal(graph, next) || starts.has(next.node))) ||
			routeInto(graph, state, only) !== undefined
		);
	};
	state.routes = state.routes.filter(stays);
}

/** why: RailOS counts the signal a route stops short of as its last cell. */
export function endsBySignal(
	graph: RailGraph,
	state: SimState,
	route: Route,
): boolean {
	const next = beyondRoute(graph, state, route);
	return next !== null && isFacingSignal(graph, next);
}
