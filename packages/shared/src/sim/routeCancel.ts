import type { Cell } from "../railway/timetable/types";
import { clearCallingOnSignal, liesAheadOfCalledOnTrain } from "./callingOn";
import { crossingChanging } from "./crossings";
import type { RailGraph, Seg } from "./graph";
import { isFacingSignal, nodeAt, nodeOf } from "./graph";
import {
	ALREADY_LOCKED_MESSAGE,
	lockedAt,
	lockRequired,
	lockRoute,
} from "./routeLock";
import { followsPreferred, forgetDeparture, isJunction } from "./routes";
import { placeName, type RunnerContext } from "./timetable";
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
 * it, where RailOS keeps the end signal in the route. So a cut that RailOS
 * makes after a signal is made at the signal here, and the signal goes red.
 * The first row that fits wins: start, signal, cell before a signal, cell
 * after a signal, any other cell.
 */
function cutAt(graph: RailGraph, segs: readonly Seg[], i: number): Cut {
	const signalAt = (n: number): boolean => {
		const seg = segs[n];
		return seg !== undefined && isFacingSignal(graph, seg);
	};
	const end = segs.length;
	if (i === 0) return { from: 0, to: end };
	if (signalAt(i)) {
		let next = i + 1;
		while (next < end && !signalAt(next)) next++;
		return { from: i, to: next };
	}
	if (signalAt(i + 1)) return { from: 0, to: i + 1 };
	if (signalAt(i - 1)) return { from: i - 1, to: end };
	return { from: i, to: end };
}

const cannotEndOn = (graph: RailGraph, seg: Seg): boolean => {
	const node = nodeOf(graph, seg.node);
	return isJunction(node) || node.crossing !== null;
};

/**
 * why: a string result is the reason what is left would not be a valid route.
 * What follows a cut always starts on a signal, which is never on points or a
 * crossing, so only the part before it needs checking.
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
		if (cannotEndOn(graph, last)) {
			return "That would leave points or a crossing at the end of the route.";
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
	return liesAheadOfCalledOnTrain(graph, state, removed)
		? "A train has been called on over that route."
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
 * why: refused while a train has been called on over the removed part, or a
 * crossing on it is still moving. What stays set must be a valid route, so
 * some cuts are refused. A stopped train on the route does not matter, but one
 * moving on the removed part or towards it may not stop at a signal that turns
 * red, so then only `lock` cancels it, and holds the removed part. RailOS
 * counts that against the signaller as a SPAD risk.
 */
export function cancelRoute(
	{ graph, state, log }: Pick<RunnerContext, "graph" | "state" | "log">,
	at: Cell,
	lock = false,
): CommandResult {
	const id = nodeAt(graph, at);
	const [route, another] = state.routes.filter((r) =>
		r.segs.some((s) => s.node === id),
	);
	if (id === null || !route) {
		return failed(
			lockedAt(state, id) ? ALREADY_LOCKED_MESSAGE : "There is no route there.",
		);
	}
	// why: a flyover can carry a route on each level, and a cell does not say which one was meant.
	if (another) {
		return failed(
			"Two routes cross there. Cancel one from elsewhere along it.",
		);
	}
	const i = route.segs.findIndex((s) => s.node === id);
	const cut = cutAt(graph, route.segs, i);
	if (i > 0 && cut.from === 0 && cut.to === route.segs.length) {
		return failed(
			"That would cancel the whole route. Right-click its start to do that.",
		);
	}
	const removed = { ...route, segs: route.segs.slice(cut.from, cut.to) };
	const problem =
		leftoverProblem(graph, route, cut.from) ??
		removalProblem(graph, state, removed);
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
	for (const seg of removed.segs) clearCallingOnSignal(state, seg.node);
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
