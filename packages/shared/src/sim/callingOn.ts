import type { Cell } from "../railway/timetable/types";
import { groupBy } from "../util/group-by";
import { crossingOpen, lowerCrossingsOn } from "./crossings";
import {
	endsAtBuffers,
	isFacingSignal,
	LINKS_PER_NODE,
	leavesMap,
	type NodeId,
	nodeAt,
	nodeOf,
	occKeyOf,
	pathOf,
	type RailGraph,
	type Seg,
} from "./graph";
import {
	fouledKey,
	hold,
	liesAgainst,
	nextSeg,
	routeKeys,
	sameSeg,
	trainKeys,
} from "./occupancy";
import { lockedHolder } from "./routeLock";
import type { ServiceIndex } from "./serviceIndex";
import type { CommandResult, Route, SimState, Train } from "./types";

/** why: RailOS only calls on toward a platform within 4 km of the protecting signal. */
const CALL_ON_RANGE_M = 4000;

/** why: calling-on authority is capped at 30 km/h, RailOS's restricted speed onto an occupied platform. */
export const CALL_ON_MAX_SPEED_MS = 30 / 3.6;

/** why: the facing train must be waiting to join, reverse, or stay, or it is not a platform the caller may draw onto. */
const ALLOWED_FACING_ACTIONS = new Set([
	"finishJoin",
	"joinedBy",
	"changeDirection",
	"finishRemainHere",
]);

interface CallingOnMatch {
	signalNode: NodeId;
	routeSegs: Seg[];
}

interface HeldAtRed {
	train: Train;
	firstAhead: Seg;
	stops: ReadonlySet<string>;
}

/** why: gathered once for every train held at a red, because a busy railway has many of both. */
interface RoutedTrack {
	held: ReadonlyMap<number, Route>;
	/** why: the segments of set routes, by the key they hold. */
	segs: ReadonlyMap<number, readonly Seg[]>;
}

const routedTrack = (graph: RailGraph, state: SimState): RoutedTrack => ({
	held: routeKeys(graph, state),
	segs: groupBy(
		state.routes.flatMap((route) => route.segs),
		(seg) => occKeyOf(graph, seg),
	),
});

function upcomingStopsBeforeReversal(
	services: ServiceIndex,
	train: Train,
): Set<string> {
	const stops = new Set<string>();
	const service = services.get(train.working.ref);
	if (!service) return stops;
	for (const a of service.actions.slice(train.working.index)) {
		if (a.kind === "changeDirection") break;
		if (a.kind === "stop") stops.add(a.location);
	}
	return stops;
}

function trainOccupancyMap(
	graph: RailGraph,
	trains: readonly Train[],
	except: Train,
): Map<number, Train> {
	const map = new Map<number, Train>();
	for (const t of trains) {
		if (t === except) continue;
		for (const s of t.segs) hold(graph, map, s, t);
	}
	return map;
}

function isFacingOtherTrain(graph: RailGraph, other: Train, seg: Seg): boolean {
	const front = other.segs.at(-1);
	if (!front) return false;
	return (
		occKeyOf(graph, front) === occKeyOf(graph, seg) && !sameSeg(front, seg)
	);
}

function canAcceptBlockingTrain(
	graph: RailGraph,
	services: ServiceIndex,
	other: Train,
	seg: Seg,
): boolean {
	if (other.segs.length === 0) return false;
	if (!isFacingOtherTrain(graph, other, seg)) return true;
	if (other.control.mode === "signaller") return true;
	const service = services.get(other.working.ref);
	const action = service?.actions[other.working.index];
	return action !== undefined && ALLOWED_FACING_ACTIONS.has(action.kind);
}

function routeConflicts(
	state: SimState,
	graph: RailGraph,
	routed: RoutedTrack,
	seg: Seg,
): boolean {
	if (lockedHolder(graph, state, seg)) return true;
	const onSameTrack = routed.segs.get(occKeyOf(graph, seg)) ?? [];
	return onSameTrack.some((other) => !sameSeg(other, seg));
}

const segKey = (seg: Seg): number =>
	(seg.node * LINKS_PER_NODE + seg.entry) * LINKS_PER_NODE + seg.exit;

function isEligibleForCallingOn(state: SimState, train: Train): boolean {
	if (state.pending || train.failed) return false;
	if (train.control.mode !== "timetable" || train.working.done) return false;
	if (
		train.status !== "waiting" ||
		train.wait !== "signal" ||
		train.speed > 0
	) {
		return false;
	}
	return train.working.at === null && train.segs.length > 0;
}

function protectingRedSignal(
	graph: RailGraph,
	state: SimState,
	lead: Seg,
): Seg | null {
	const firstAhead = nextSeg(graph, state.lies, lead);
	if (!firstAhead || !isFacingSignal(graph, firstAhead)) return null;
	if (state.aspects[firstAhead.node] !== 0) return null;
	if (state.callingOnSignals.includes(firstAhead.node)) return null;
	return firstAhead;
}

function isTargetPlatformCell(
	graph: RailGraph,
	cur: Seg,
	leadStation: string | null,
	stops: ReadonlySet<string>,
): boolean {
	const node = nodeOf(graph, cur.node);
	if (
		!node.location ||
		node.location === leadStation ||
		!stops.has(node.location)
	) {
		return false;
	}
	return node.kind !== "switch" || pathOf(graph, cur)?.rail === 0;
}

function isStepBlocked(
	graph: RailGraph,
	state: SimState,
	routed: RoutedTrack,
	cur: Seg,
	stepNum: number,
	platformIndex: number,
	fouled: boolean,
): boolean {
	if (fouled && platformIndex < 0) return true;
	if (stepNum <= 1) return false;
	if (leavesMap(graph, cur) || endsAtBuffers(graph, cur)) return true;
	if (isFacingSignal(graph, cur)) return true;
	return platformIndex < 0 && routeConflicts(state, graph, routed, cur);
}

function matchBlockingPlatform(
	graph: RailGraph,
	services: ServiceIndex,
	blocking: Train,
	cur: Seg,
	path: readonly Seg[],
	platformIndex: number,
): Seg[] | null {
	if (platformIndex < 0) return null;
	if (!canAcceptBlockingTrain(graph, services, blocking, cur)) return null;
	return path.slice(0, platformIndex + 1);
}

function stepDistanceM(graph: RailGraph, cur: Seg, stepNum: number): number {
	return stepNum === 1 ? 0 : (pathOf(graph, cur)?.lengthM ?? 0);
}

function walkCallingOnRoute(
	graph: RailGraph,
	state: SimState,
	services: ServiceIndex,
	routed: RoutedTrack,
	{ train, firstAhead, stops }: HeldAtRed,
): Seg[] | null {
	const lead = train.segs.at(-1);
	if (!lead) return null;
	const leadStation = nodeOf(graph, lead.node).location;
	const others = trainOccupancyMap(graph, state.trains, train);
	const isFouled = (seg: Seg): boolean =>
		[others, routed.held].some(
			(held) => fouledKey(graph, held, seg) !== undefined,
		);
	const seen = new Set<number>();
	const path: Seg[] = [];

	let cur: Seg | null = firstAhead;
	let stepNum = 1;
	let distance = 0;
	let platformIndex = -1;

	while (cur && distance <= CALL_ON_RANGE_M) {
		const sk = segKey(cur);
		if (seen.has(sk) || liesAgainst(graph, state.lies, cur)) return null;
		seen.add(sk);

		const blocking = others.get(occKeyOf(graph, cur));
		if (blocking) {
			return matchBlockingPlatform(
				graph,
				services,
				blocking,
				cur,
				path,
				platformIndex,
			);
		}
		const fouled = isFouled(cur);
		if (
			isStepBlocked(graph, state, routed, cur, stepNum, platformIndex, fouled)
		) {
			return null;
		}
		if (
			platformIndex < 0 &&
			isTargetPlatformCell(graph, cur, leadStation, stops)
		) {
			platformIndex = path.length;
		}

		path.push(cur);
		distance += stepDistanceM(graph, cur, stepNum);
		cur = nextSeg(graph, state.lies, cur);
		stepNum++;
	}
	return null;
}

function heldAtRed(
	graph: RailGraph,
	state: SimState,
	services: ServiceIndex,
	train: Train,
): HeldAtRed | null {
	if (!isEligibleForCallingOn(state, train)) return null;
	const stops = upcomingStopsBeforeReversal(services, train);
	if (stops.size === 0) return null;
	const front = train.segs.at(-1);
	const firstAhead = front && protectingRedSignal(graph, state, front);
	return firstAhead ? { train, firstAhead, stops } : null;
}

/** why: unbroken stretches of `segs` that `held` does not claim, in path order. */
function freeRuns(segs: readonly Seg[], held: (seg: Seg) => boolean): Seg[][] {
	const runs: Seg[][] = [];
	let run: Seg[] = [];
	for (const seg of segs) {
		if (!held(seg)) {
			run.push(seg);
			continue;
		}
		if (run.length > 0) runs.push(run);
		run = [];
	}
	if (run.length > 0) runs.push(run);
	return runs;
}

/**
 * why: which trains may be called on, and where to. Nothing in a step goes by
 * it, so it is worked out when a view or the signaller asks, and never stored.
 */
export function callingOnMatches(
	graph: RailGraph,
	state: SimState,
	services: ServiceIndex,
): ReadonlyMap<Train, CallingOnMatch> {
	const matches = new Map<Train, CallingOnMatch>();
	const held = state.trains.flatMap(
		(train) => heldAtRed(graph, state, services, train) ?? [],
	);
	if (held.length === 0) return matches;
	const routed = routedTrack(graph, state);
	for (const at of held) {
		const routeSegs = walkCallingOnRoute(graph, state, services, routed, at);
		if (routeSegs) {
			matches.set(at.train, { signalNode: at.firstAhead.node, routeSegs });
		}
	}
	return matches;
}

export function clearCallingOnSignal(state: SimState, nodeId: NodeId): void {
	if (!state.callingOnSignals.includes(nodeId)) return;
	state.callingOnSignals = state.callingOnSignals.filter((id) => id !== nodeId);
}

/** why: the signal must go back to a plain red, or it would still let the train past. */
export function endCallingOn(state: SimState, train: Train): void {
	train.callingOn = false;
	if (train.allowedCallOnNode === null) return;
	clearCallingOnSignal(state, train.allowedCallOnNode);
	train.allowedCallOnNode = null;
}

/**
 * why: the red signal does not hold a called-on train, so nothing else keeps it
 * off a crossing whose barriers are still moving. Only the locked path counts;
 * past it, no route is bringing the barriers down.
 */
export function clearedCallOnNode(
	graph: RailGraph,
	state: SimState,
	train: Train,
): NodeId | null {
	const lead = train.segs.at(-1);
	if (train.allowedCallOnNode === null || !lead) return null;
	const locked = routeKeys(graph, state);
	const seen = new Set<number>();
	for (
		let cur = nextSeg(graph, state.lies, lead);
		cur && locked.has(occKeyOf(graph, cur)) && !seen.has(segKey(cur));
		cur = nextSeg(graph, state.lies, cur)
	) {
		if (!crossingOpen(graph, state, cur.node)) return null;
		seen.add(segKey(cur));
	}
	return train.allowedCallOnNode;
}

export function callOn(
	graph: RailGraph,
	state: SimState,
	services: ServiceIndex,
	at: Cell,
): CommandResult {
	if (state.run === "paused") {
		return { ok: false, message: "Cannot call on while paused." };
	}
	const signalNode = nodeAt(graph, at);
	if (signalNode === null || nodeOf(graph, signalNode).signalExit === null) {
		return { ok: false, message: "There is no signal there." };
	}
	for (const [train, match] of callingOnMatches(graph, state, services)) {
		if (match.signalNode !== signalNode) continue;

		if (!state.callingOnSignals.includes(signalNode)) {
			state.callingOnSignals.push(signalNode);
		}
		train.callingOn = true;
		train.allowedCallOnNode = signalNode;

		// why: a route already holding part of the path keeps it; each free stretch left over gets its own route, so every cell to the platform is locked.
		const existingRoutes = routeKeys(graph, state);
		const occupied = trainKeys(graph, state.trains);
		const held = (s: Seg) =>
			existingRoutes.has(occKeyOf(graph, s)) ||
			occupied.has(occKeyOf(graph, s));
		for (const segs of freeRuns(match.routeSegs, held)) {
			const route: Route = {
				id: `R${state.nextRouteId++}`,
				kind: "unrestricted",
				segs,
			};
			state.routes.push(route);
			lowerCrossingsOn(graph, state, route);
		}
		return { ok: true };
	}
	return { ok: false, message: "No train can be called on at that signal." };
}
