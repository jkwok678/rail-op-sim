import type { Cell } from "../railway/timetable/types";
import type { NodeId, RailGraph, Seg } from "./graph";
import { nodeAt, nodeOf } from "./graph";
import type { PerformanceLog } from "./log";
import { routeKeys, trainKeys } from "./occupancy";
import { heldMessage } from "./routeLock";
import type { CommandResult, CrossingState, Route, SimState } from "./types";

/** why: RailOS takes 30 seconds of timetable time to lower the barriers. */
const LOWER_S = 30;
/** why: raising is quicker than lowering, so the road reopens in 10 seconds. */
const RAISE_S = 10;
/** why: once a train has crossed, only down-time past three minutes counts as excess. */
const ALLOWANCE_S = 180;
/** why: slower than 1 km/h is not a strike on the road. */
const STRIKE_SPEED_MS = 1 / 3.6;

const failed = (message: string): { ok: false; message: string } => ({
	ok: false,
	message,
});

export function initialCrossings(graph: RailGraph): CrossingState[] {
	return graph.crossings.map(() => ({
		barriers: "up",
		changeAt: 0,
		downSince: 0,
		trainSeen: false,
		manual: false,
		warned: false,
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
			crossing.warned = false;
		} else if (crossing.barriers === "raising") {
			crossing.barriers = "up";
			crossing.manual = false;
		}
	}
}

interface Use {
	trainOn: boolean;
	routed: boolean;
}

/** why: one place decides when barriers may rise by themselves, so a new reason to hold them down is added here. */
function mayRiseByItself(crossing: CrossingState, use: Use): boolean {
	return !crossing.manual && !use.trainOn && !use.routed;
}

function startRaising(state: SimState, crossing: CrossingState): void {
	const allowed = crossing.trainSeen ? ALLOWANCE_S : 0;
	const excess = state.time - crossing.downSince - allowed;
	if (excess > 0) state.counters.excessLcDownMins += excess / 60;
	crossing.barriers = "raising";
	crossing.changeAt = state.time + changeTime(state, RAISE_S);
}

export function workCrossings(
	graph: RailGraph,
	state: SimState,
	log: PerformanceLog,
): void {
	finishChanges(state);
	const trains = trainKeys(graph, state.trains);
	const routes = routeKeys(graph, state);
	graph.crossings.forEach((lc, i) => {
		const crossing = state.crossings[i];
		if (crossing?.barriers !== "down") return;
		const keys = lc.nodes.flatMap((id) => nodeOf(graph, id).occKeys);
		const use = {
			trainOn: keys.some((key) => trains.has(key)),
			routed: keys.some((key) => routes.has(key)),
		};
		if (use.trainOn) crossing.trainSeen = true;
		warnIfForgotten(graph, state, log, lc.nodes, crossing, use);
		if (mayRiseByItself(crossing, use)) startRaising(state, crossing);
	});
	finishChanges(state);
}

/** why: RailOS flashes a hand-lowered crossing nobody uses as a reminder. Once per spell, not every step. */
function warnIfForgotten(
	graph: RailGraph,
	state: SimState,
	log: PerformanceLog,
	nodes: readonly NodeId[],
	crossing: CrossingState,
	use: Use,
): void {
	const forgotten = crossing.manual && !use.trainOn && !use.routed;
	if (forgotten && !crossing.warned) {
		const first = nodes[0] === undefined ? null : nodeOf(graph, nodes[0]).cell;
		const where = first ? ` at ${first.gx}, ${first.gy}` : "";
		log.warning(
			state.time,
			`The level crossing${where} was lowered by hand and has no route or train over it. Click it to raise it.`,
		);
	}
	crossing.warned = forgotten;
}

/** why: RailOS lets no route be set over a hand-lowered crossing while its barriers move. */
export function movingByHand(
	graph: RailGraph,
	state: SimState,
	segs: readonly Seg[],
): boolean {
	return segs.some((seg) => {
		const crossing = crossingAt(graph, state, seg.node);
		return crossing?.manual && crossing.barriers !== "down";
	});
}

/**
 * why: RailOS lowers an idle crossing by hand, or raises one it lowered that way.
 * A crossing lowered for a route rises by itself, so clicking it does nothing.
 */
export function toggleCrossing(
	graph: RailGraph,
	state: SimState,
	at: Cell,
): CommandResult {
	const id = nodeAt(graph, at);
	const index = id === null ? null : nodeOf(graph, id).crossing;
	const crossing = index === null ? undefined : state.crossings[index];
	const lc = index === null ? undefined : graph.crossings[index];
	if (!crossing || !lc) return failed("That is not a level crossing.");
	if (state.run === "paused") {
		return failed("Level crossings cannot be changed while paused.");
	}
	if (crossing.barriers === "lowering" || crossing.barriers === "raising") {
		return failed("That level crossing is still moving.");
	}
	if (crossing.barriers === "up") {
		crossing.manual = true;
		crossing.barriers = "lowering";
		crossing.changeAt = state.time + changeTime(state, LOWER_S);
		finishChanges(state);
		return { ok: true };
	}
	if (!crossing.manual) {
		return failed(
			"That level crossing was lowered for a route. It rises by itself.",
		);
	}
	const keys = lc.nodes.flatMap((node) => nodeOf(graph, node).occKeys);
	const trains = trainKeys(graph, state.trains);
	if (keys.some((key) => trains.has(key))) {
		return failed("A train is on that level crossing.");
	}
	const routes = routeKeys(graph, state);
	const heldKey = keys.find((key) => routes.has(key));
	if (heldKey !== undefined) {
		return failed(
			heldMessage(
				state,
				routes.get(heldKey),
				"A route is set over that level crossing.",
			),
		);
	}
	startRaising(state, crossing);
	finishChanges(state);
	return { ok: true };
}

export function hitsRoadTraffic(
	graph: RailGraph,
	state: SimState,
	seg: Seg,
	speed: number,
): boolean {
	return speed > STRIKE_SPEED_MS && !crossingOpen(graph, state, seg.node);
}
