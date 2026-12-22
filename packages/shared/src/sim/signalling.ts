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
	nodeOf,
	type RailGraph,
	type Seg,
	segLength,
} from "./graph";
import { sameSeg } from "./occupancy";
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

/** why: signals beyond the railway are taken to stand this far apart, as in RailOS. */
const OUTSIDE_SECTION_M = 1200;

/** why: however far back the last signal is, the train runs at least this far beyond the exit before it clears. */
const MIN_CLEAR_M = 100;

const SLOW_MS = 20 / 3.6;

/** why: the same delay for each stage, because dividing by a crawl or a standstill would take for ever. */
const SLOW_STAGE_S = 60;

/** why: metres from the exit back to and including the last signal, or the points before it. */
function lastSectionM(graph: RailGraph, segs: readonly Seg[]): number {
	let metres = 0;
	for (const seg of [...segs].reverse()) {
		if (metres >= OUTSIDE_SECTION_M) break;
		metres += segLength(graph, seg);
		if (isFacingSignal(graph, seg)) break;
		if (nodeOf(graph, seg.node).kind === "switch") break;
	}
	return metres;
}

/**
 * why: `speed` is in m/s, and the train is taken to keep to it. Only automatic
 * signals work themselves behind a train, so other routes record nothing.
 */
export function recordDeparture(
	graph: RailGraph,
	state: SimState,
	seg: Seg,
	speed: number,
): void {
	const route = state.routes.find((r) => {
		const last = r.segs.at(-1);
		return r.kind === "auto" && last !== undefined && sameSeg(last, seg);
	});
	if (!route) return;
	const slow = speed <= SLOW_MS;
	const firstM = Math.max(
		MIN_CLEAR_M,
		OUTSIDE_SECTION_M - lastSectionM(graph, route.segs),
	);
	const first = state.time + (slow ? SLOW_STAGE_S : firstM / speed);
	const stage = slow ? SLOW_STAGE_S : OUTSIDE_SECTION_M / speed;
	state.departures = [
		...state.departures.filter((d) => d.exit !== seg.node),
		{ exit: seg.node, clearsAt: [first, first + stage, first + 2 * stage] },
	];
}

/**
 * why: what the last signal steps up from, so blocked until the train is
 * clear of the first signal beyond the exit. Only automatic routes wait, as in
 * RailOS. A preferred or unrestricted route is the signaller's own decision.
 */
function beyondExit(state: SimState, route: Route, exit: NodeId): number {
	const departure = state.departures.find((d) => d.exit === exit);
	if (route.kind !== "auto" || !departure) return GREEN;
	const stages = departure.clearsAt.filter((at) => state.time >= at).length;
	return BLOCKED + stages;
}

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
	if (leavesMap(graph, last)) {
		return { value: beyondExit(state, route, last.node) };
	}
	// why: buffers count as a red signal.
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
