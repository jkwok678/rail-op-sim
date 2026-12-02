import type { NodeId, RailGraph, Seg } from "./graph";
import { nodeOf } from "./graph";
import { routeKeys, trainKeys } from "./occupancy";
import type { CrossingState, Route, SimState } from "./types";

/** why: RailOS takes 30 seconds of timetable time to lower the barriers. */
const LOWER_S = 30;
/** why: raising is quicker than lowering, so the road reopens in 10 seconds. */
const RAISE_S = 10;
/** why: once a train has crossed, only down-time past three minutes counts as excess. */
const ALLOWANCE_S = 180;
/** why: slower than 1 km/h is not a strike on the road. */
const STRIKE_SPEED_MS = 1 / 3.6;

export function initialCrossings(graph: RailGraph): CrossingState[] {
	return graph.crossings.map(() => ({
		barriers: "up",
		changeAt: 0,
		downSince: 0,
		trainSeen: false,
	}));
}

/**
 * why: before the clock starts the barriers move at once. Below ×1 the same
 * real time is kept by shortening the timetable seconds.
 */
function changeTime(state: SimState, seconds: number): number {
	return state.run === "prestart" ? 0 : seconds * Math.min(1, state.speed);
}

function crossingAt(
	graph: RailGraph,
	state: SimState,
	node: NodeId,
): CrossingState | null {
	const index = nodeOf(graph, node).crossing;
	return index === null ? null : (state.crossings[index] ?? null);
}

/** why: the railway is closed until the barriers are down, including while they are moving. */
export function crossingOpen(
	graph: RailGraph,
	state: SimState,
	node: NodeId,
): boolean {
	const crossing = crossingAt(graph, state, node);
	return crossing === null || crossing.barriers === "down";
}

export function crossingChanging(
	graph: RailGraph,
	state: SimState,
	segs: readonly Seg[],
): boolean {
	return segs.some((seg) => {
		const barriers = crossingAt(graph, state, seg.node)?.barriers;
		return barriers === "lowering" || barriers === "raising";
	});
}

export function lowerCrossingsOn(
	graph: RailGraph,
	state: SimState,
	route: Route,
): void {
	for (const seg of route.segs) {
		const crossing = crossingAt(graph, state, seg.node);
		if (!crossing || crossing.barriers === "down") continue;
		if (crossing.barriers === "lowering") continue;
		crossing.barriers = "lowering";
		crossing.changeAt = state.time + changeTime(state, LOWER_S);
	}
	finishChanges(state);
}

function finishChanges(state: SimState): void {
	for (const crossing of state.crossings) {
		if (state.time + 1e-9 < crossing.changeAt) continue;
		if (crossing.barriers === "lowering") {
			crossing.barriers = "down";
			crossing.downSince = state.time;
			crossing.trainSeen = false;
		} else if (crossing.barriers === "raising") {
			crossing.barriers = "up";
		}
	}
}

export function workCrossings(graph: RailGraph, state: SimState): void {
	finishChanges(state);
	const trains = trainKeys(graph, state.trains);
	const routes = routeKeys(graph, state);
	graph.crossings.forEach((lc, i) => {
		const crossing = state.crossings[i];
		if (crossing?.barriers !== "down") return;
		const keys = lc.nodes.flatMap((id) => nodeOf(graph, id).occKeys);
		const trainOn = keys.some((key) => trains.has(key));
		if (trainOn) crossing.trainSeen = true;
		if (trainOn || keys.some((key) => routes.has(key))) return;
		const allowed = crossing.trainSeen ? ALLOWANCE_S : 0;
		const excess = state.time - crossing.downSince - allowed;
		if (excess > 0) state.counters.excessLcDownMins += excess / 60;
		crossing.barriers = "raising";
		crossing.changeAt = state.time + changeTime(state, RAISE_S);
	});
	finishChanges(state);
}

export function hitsRoadTraffic(
	graph: RailGraph,
	state: SimState,
	seg: Seg,
	speed: number,
): boolean {
	return speed > STRIKE_SPEED_MS && !crossingOpen(graph, state, seg.node);
}
