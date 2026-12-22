/**
 * why: every aspect is recomputed each step. RailOS updates them incrementally;
 * recomputing is correct by construction and cheap on a hand-built railway.
 * A signal clears only along a set route, one step better than the next signal
 * ahead, and stays red while a train or a crossing that is not down stands between.
 */

import { crossingOpen } from "./crossings";
import {
	endsAtBuffers,
	isFacingSignal,
	leavesMap,
	type NodeId,
	type RailGraph,
} from "./graph";
import { beyondRoute } from "./routes";
import type { Route, SimState } from "./types";

const RED = 0;
const GREEN = 3;

/** why: nothing to step up from. A train, a crossing that is not down, or the end of the route lies ahead. */
const BLOCKED = -1;

/** why: four passes is enough for red to step up to green along any chain. */
const PASSES = 4;

/** why: one step less restrictive than the signal ahead, and red when that ahead is blocked. */
const behind = (ahead: number): number =>
	ahead < 0 ? RED : Math.min(GREEN, ahead + 1);

interface RouteSignal {
	node: NodeId;
	/** why: something stands between this signal and the next one ahead on the route. */
	blocked: boolean;
}

interface RouteAspects {
	/** why: far end first, the order the aspects step up in. */
	signals: RouteSignal[];
	/** why: a fixed value, or the signal past the end whose own aspect may still be settling. */
	end: { value: number } | { signal: NodeId };
}

function routeEnd(
	graph: RailGraph,
	state: SimState,
	route: Route,
): RouteAspects["end"] {
	const last = route.segs.at(-1);
	if (!last) return { value: BLOCKED };
	// why: the world beyond an exit is clear. Buffers count as a red signal.
	if (leavesMap(graph, last)) return { value: GREEN };
	if (endsAtBuffers(graph, last)) return { value: RED };
	const next = beyondRoute(graph, state, route);
	return next && isFacingSignal(graph, next)
		? { signal: next.node }
		: { value: BLOCKED };
}

/** why: trains and crossings do not move while aspects settle, so each route is walked once, not once a pass. */
function surveyRoute(
	graph: RailGraph,
	state: SimState,
	route: Route,
	isOccupied: (route: Route, index: number) => boolean,
): RouteAspects {
	const signals: RouteSignal[] = [];
	let blocked = false;
	for (let i = route.segs.length - 1; i >= 0; i--) {
		const seg = route.segs[i];
		if (!seg) continue;
		blocked ||= isOccupied(route, i) || !crossingOpen(graph, state, seg.node);
		if (!isFacingSignal(graph, seg)) continue;
		signals.push({ node: seg.node, blocked });
		blocked = false;
	}
	return { signals, end: routeEnd(graph, state, route) };
}

/** why: true when an aspect moved, so a pass that moves none is the last one needed. */
function stepUp({ signals, end }: RouteAspects, aspects: number[]): boolean {
	let ahead = "value" in end ? end.value : (aspects[end.signal] ?? BLOCKED);
	let moved = false;
	for (const { node, blocked } of signals) {
		ahead = behind(blocked ? BLOCKED : ahead);
		if (aspects[node] === ahead) continue;
		aspects[node] = ahead;
		moved = true;
	}
	return moved;
}

export function computeAspects(
	graph: RailGraph,
	state: SimState,
	isOccupied: (route: Route, index: number) => boolean,
): number[] {
	const aspects = graph.nodes.map(() => RED);
	const routes = state.routes.map((route) =>
		surveyRoute(graph, state, route, isOccupied),
	);
	for (let pass = 0; pass < PASSES; pass++) {
		let moved = false;
		for (const route of routes) moved = stepUp(route, aspects) || moved;
		if (!moved) break;
	}
	return aspects;
}
