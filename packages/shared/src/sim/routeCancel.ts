import type { Cell } from "../railway/timetable/types";
import { crossingChanging } from "./crossings";
import type { NodeId, RailGraph } from "./graph";
import { isFacingSignal, nodeAt, nodeOf, placeName } from "./graph";
import {
	ALREADY_LOCKED_MESSAGE,
	lockedAt,
	lockRequired,
	lockRoute,
} from "./routeLock";
import {
	endsBySignal,
	followsPreferred,
	forgetDeparture,
	isJunction,
} from "./routes";
import type { RunnerContext } from "./timetable";
import type { CommandResult, Route, SimState } from "./types";

const failed = (message: string): { ok: false; message: string } => ({
	ok: false,
	message,
});

/** why: the cells a cut takes out, from `from` up to but not including `to`. */
interface Cut {
	from: number;
	to: number;
}

/**
 * why: our routes stop short of their end signal and the next route starts on
 * it, where RailOS keeps the end signal in the route. So the last cell of a
 * preferred or automatic one counts as the cell before a signal, and a cut that
 * RailOS makes after a signal is made at the signal here, which goes red.
 * The first row that fits wins, in the order RailOS tries them: start, cell
 * before a signal, signal, cell after a signal, any other cell.
 */
function cutAt(
	graph: RailGraph,
	state: SimState,
	route: Route,
	i: number,
): Cut {
	const { segs } = route;
	const end = segs.length;
	const signalAt = (n: number): boolean => {
		if (n === end) {
			return followsPreferred(route.kind) && endsBySignal(graph, state, route);
		}
		const seg = segs[n];
		return seg !== undefined && isFacingSignal(graph, seg);
	};
	if (i === 0) return { from: 0, to: end };
	if (signalAt(i + 1)) return { from: 0, to: i + 1 };
	if (signalAt(i)) {
		let next = i + 1;
		while (next < end && !signalAt(next)) next++;
		return { from: i, to: next };
	}
	if (signalAt(i - 1)) return { from: i - 1, to: end };
	return { from: i, to: end };
}

/**
 * why: a string result is the reason what is left would not be a valid route.
 * What follows a cut always starts on a signal, which is never on points or a
 * flyover, so only the part before it needs checking.
 */
function leftoverProblem(
	graph: RailGraph,
	route: Route,
	from: number,
): string | null {
	const { segs, kind } = route;
	const last = segs[from - 1];
	const next = segs[from];
	if (last && next && !isFacingSignal(graph, next)) {
		if (followsPreferred(kind)) {
			return `What is left of ${kind === "auto" ? "an automatic" : "a preferred"} route must end at a signal. Cancel from a signal, the cell next to one, or the start.`;
		}
		if (from === 1) return "That would leave only one cell of the route.";
		if (isJunction(nodeOf(graph, last.node))) {
			return "That would leave points or crossing tracks at the end of the route.";
		}
	}
	return null;
}

/** why: these hold whether or not a train is near, so a lock cannot get round them. */
function removalProblem(
	graph: RailGraph,
	state: SimState,
	removed: Route,
): string | null {
	if (crossingChanging(graph, state, removed.segs)) {
		return "The level crossing on that route is still moving.";
	}
	return state.lockedRoutes.some((lock) => lock.partOf === removed.id)
		? "Part of that route is locked. Wait for the lock to end."
		: null;
}

/**
 * why: the old id stays with the part at the rear, so a route that only loses
 * its front keeps its id. Whatever lies beyond a cut in the middle is a new
 * route with its own id. Nothing but the view reads ids.
 */
function splitRoute(state: SimState, route: Route, { from, to }: Cut): void {
	const { segs } = route;
	const tail = segs.slice(to);
	if (from > 0) {
		route.segs = segs.slice(0, from);
		if (tail.length > 0) {
			const rest = {
				id: `R${state.nextRouteId++}`,
				kind: route.kind,
				segs: tail,
			};
			state.routes.splice(state.routes.indexOf(route) + 1, 0, rest);
		}
	} else if (tail.length > 0) route.segs = tail;
	else state.routes.splice(state.routes.indexOf(route), 1);
}

/**
 * why: RailOS looks back for trains from the start when the rear of the route
 * goes, or else from the first cell past the signal that is about to turn red,
 * so that signal still counts as one between the train and the cut.
 */
function lookBackFrom(
	graph: RailGraph,
	{ segs }: Route,
	{ from }: Cut,
): number {
	const first = segs[from];
	return from > 0 && first && isFacingSignal(graph, first) ? from + 1 : from;
}

/**
 * why: what a click on one cell takes out, or the reason it takes out nothing. RailOS refuses a click on a flyover, which can carry a route on
 * each level and does not say which one was meant.
 */
function chooseCut(
	graph: RailGraph,
	state: SimState,
	route: Route,
	id: NodeId,
): Cut | string {
	if (nodeOf(graph, id).kind === "flyover") {
		return "A route cannot be cancelled from a flyover. Cancel it from elsewhere along it.";
	}
	const i = route.segs.findIndex((s) => s.node === id);
	const cut = cutAt(graph, state, route, i);
	if (i > 0 && cut.from === 0 && cut.to === route.segs.length) {
		return "That would cancel the whole route. Right-click its start to do that.";
	}
	return leftoverProblem(graph, route, cut.from) ?? cut;
}

/**
 * why: refused while a crossing on the removed part is still moving, or another
 * part of the route is locked. What stays set must be a valid route, so some
 * cuts are refused. A train called on over the route does not stop it, as in
 * RailOS: the train keeps its authority and runs on with no route. Nor does a
 * stopped train on the route. One moving on the removed part or towards it may
 * not stop at a signal that turns red, so then only `lock` cancels it, and
 * holds the removed part. RailOS counts that against the signaller as a SPAD
 * risk.
 */
export function cancelRoute(
	{ graph, state, log }: Pick<RunnerContext, "graph" | "state" | "log">,
	at: Cell,
	lock = false,
): CommandResult {
	const id = nodeAt(graph, at);
	const route = state.routes.find((r) => r.segs.some((s) => s.node === id));
	if (id === null || !route) {
		return failed(
			lockedAt(state, id) ? ALREADY_LOCKED_MESSAGE : "There is no route there.",
		);
	}
	const cut = chooseCut(graph, state, route, id);
	if (typeof cut === "string") return failed(cut);
	const removed = { ...route, segs: route.segs.slice(cut.from, cut.to) };
	const problem = removalProblem(graph, state, removed);
	if (problem) return failed(problem);
	const from = lookBackFrom(graph, route, cut);
	const mustLock = lockRequired(graph, state, route, removed.segs, from);
	if (mustLock && cut.from > 0 && cut.to < route.segs.length) {
		return failed(
			"A moving train is too close to cancel only as far as the next signal. Cancel from the cell after the signal to lock the rest of the route.",
		);
	}
	if (mustLock && !lock) {
		return {
			ok: false,
			message: "A moving train is on that route or coming towards it.",
			canLock: true,
		};
	}
	forgetDeparture(state, route);
	splitRoute(state, route, cut);
	if (!mustLock) return { ok: true };
	state.counters.spadRisks++;
	log.error(
		state.time,
		`SPAD RISK: signals reset ahead of a train, route cancelled at ${placeName(nodeOf(graph, id))}`,
	);
	return lockRoute(state, removed);
}
