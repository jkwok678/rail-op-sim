/**
 * why: aspects are always worked out from scratch, and only when something they
 * go by has changed. RailOS updates them signal by signal, which is easier to
 * get wrong.
 * A signal clears only along a set route, one step better than the next signal
 * ahead, and stays red while a train or a crossing that is not down stands between,
 * or until it is repaired if it has failed.
 */

import { SignalAspect } from "../railway/track/signal-aspects";
import { crossingOpen } from "./crossings";
import { hasFailed } from "./failures";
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
import type { Departure, Route, SimState } from "./types";

const RED = 0;
const GREEN = 3;

/** why: nothing to step up from. A train, a crossing that is not down, or the end of the route lies ahead. */
const BLOCKED = -1;

/** why: one step less restrictive than the signal ahead, and red when that ahead is blocked. */
const behind = (ahead: number): number =>
	ahead < 0 ? RED : Math.min(GREEN, ahead + 1);

/**
 * why: a clear ground signal is not one a driver runs up to, so RailOS lets the
 * signal behind it show the same aspect, not one better. A red one counts as
 * any other red.
 */
function seenFromBehind(
	graph: RailGraph,
	signal: NodeId,
	aspect: number,
): number {
	const ground = nodeOf(graph, signal).signalAspects === SignalAspect.SHUNT;
	return ground && aspect > RED ? aspect - 1 : aspect;
}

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
	return BLOCKED + stagesCleared(state, departure);
}

const stagesCleared = (state: SimState, { clearsAt }: Departure): number =>
	clearsAt.filter((at) => state.time >= at).length;

interface RouteSignal {
	node: NodeId;
	/** why: something stands between this signal and the next one ahead on the route. */
	blocked: boolean;
	failed: boolean;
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
		signals.push({
			node: seg.node,
			blocked,
			failed: hasFailed(state, seg.node),
		});
		blocked = false;
	}
	return { signals, end: routeEnd(graph, state, route) };
}

/** why: true when an aspect moved, so a pass that moves none is the last one needed. */
function stepUp(
	graph: RailGraph,
	{ signals, end }: RouteAspects,
	aspects: number[],
): boolean {
	let ahead =
		"value" in end
			? end.value
			: seenFromBehind(graph, end.signal, aspects[end.signal] ?? RED);
	let moved = false;
	for (const { node, blocked, failed } of signals) {
		const aspect = failed ? RED : behind(blocked ? BLOCKED : ahead);
		ahead = seenFromBehind(graph, node, aspect);
		if (aspects[node] === aspect) continue;
		aspects[node] = aspect;
		moved = true;
	}
	return moved;
}

/**
 * why: everything `computeAspects` goes by, so the aspects stand while this list
 * is the same. Whatever a new signalling rule reads must be added here.
 * Points are left out, because a signal has one way through and a route ends
 * short of any other cell at red. A route only ever loses cells from its ends
 * while it keeps its id, so its two ends say which are left.
 */
export function aspectInputs(state: SimState): unknown[] {
	return [
		...state.trains.flatMap((train) => train.segs),
		...state.routes.flatMap(({ id, kind, segs }) => [
			id,
			kind,
			segs[0],
			segs.at(-1),
		]),
		...state.crossings.map(({ barriers }) => barriers === "down"),
		// why: failures and departures are both numbers, so the count keeps one from passing for the other.
		state.failures.length,
		...state.failures.map(({ node }) => node),
		...state.departures.flatMap((d) => [d.exit, stagesCleared(state, d)]),
	];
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
	// why: every pass starts from red and only steps up, so this ends. Ground signals make the number of passes depend on the railway.
	for (let moved = true; moved; ) {
		moved = false;
		for (const route of routes) moved = stepUp(graph, route, aspects) || moved;
	}
	return aspects;
}
