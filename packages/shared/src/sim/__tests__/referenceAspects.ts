/**
 * The engine's first, plainest working-out of the aspects: full passes over
 * every route, enough for the furthest one to settle, looking at every train and crossing again each time. Too
 * slow to run on each step, but easy to trust, so the tests hold
 * `computeAspects` to it. Change it only when the signalling rules change.
 */

import { crossingOpen } from "../crossings";
import {
	endsAtBuffers,
	isFacingSignal,
	leavesMap,
	type RailGraph,
} from "../graph";
import { beyondRoute } from "../routes";
import type { Route, SimState } from "../types";

const RED = 0;
const GREEN = 3;

/** why: nothing to step up from. A train, a crossing that is not down, or the end of the route lies ahead. */
const BLOCKED = -1;

/** why: one step less restrictive than the signal ahead, and red when that ahead is blocked. */
const behind = (ahead: number): number =>
	ahead < 0 ? RED : Math.min(GREEN, ahead + 1);

/** why: a ground signal that is clear passes on its own aspect, so the one behind it does not step up. */
function pastSignal(graph: RailGraph, node: number, aspect: number): number {
	const ground = graph.nodes[node]?.signalAspects === 1;
	return ground && aspect > 0 ? aspect - 1 : aspect;
}

function endValue(
	graph: RailGraph,
	state: SimState,
	route: Route,
	aspects: readonly number[],
): number {
	const last = route.segs.at(-1);
	if (!last) return BLOCKED;
	// why: the world beyond an exit is clear, unless a train has just left there
	// by automatic signals. Buffers count as a red signal.
	if (leavesMap(graph, last)) {
		const left = state.departures.find((d) => d.exit === last.node);
		if (!left || route.kind !== "auto") return GREEN;
		const [yellow, doubleYellow, green] = left.clearsAt;
		if (state.time < yellow) return BLOCKED;
		if (state.time < doubleYellow) return 0;
		return state.time < green ? 1 : GREEN;
	}
	if (endsAtBuffers(graph, last)) return RED;
	const next = beyondRoute(graph, state, route);
	if (next && isFacingSignal(graph, next)) {
		return pastSignal(graph, next.node, aspects[next.node] ?? 0);
	}
	return BLOCKED;
}

function setRouteAspects(
	graph: RailGraph,
	state: SimState,
	route: Route,
	occupied: (index: number) => boolean,
	aspects: number[],
): void {
	let ahead = endValue(graph, state, route, aspects);
	for (let i = route.segs.length - 1; i >= 0; i--) {
		const seg = route.segs[i];
		if (!seg) continue;
		if (occupied(i) || !crossingOpen(graph, state, seg.node)) {
			ahead = BLOCKED;
		}
		if (isFacingSignal(graph, seg)) {
			const failed = state.failures.some((f) => f.node === seg.node);
			const aspect = failed ? RED : behind(ahead);
			aspects[seg.node] = aspect;
			ahead = pastSignal(graph, seg.node, aspect);
		}
	}
}

export function referenceAspects(
	graph: RailGraph,
	state: SimState,
	isOccupied: (route: Route, index: number) => boolean,
): number[] {
	const aspects = graph.nodes.map(() => RED);
	// why: the end of each route steps up at most three times, and every pass but the last moves at least one.
	const passes = 3 * state.routes.length + 1;
	for (let pass = 0; pass < passes; pass++) {
		for (const route of state.routes) {
			setRouteAspects(
				graph,
				state,
				route,
				(i) => isOccupied(route, i),
				aspects,
			);
		}
	}
	return aspects;
}
