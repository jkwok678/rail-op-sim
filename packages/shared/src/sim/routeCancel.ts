import type { Cell } from "../railway/timetable/types";
import { clearCallingOnSignal, liesAheadOfCalledOnTrain } from "./callingOn";
import { crossingChanging } from "./crossings";
import type { RailGraph, Seg } from "./graph";
import { isFacingSignal, nodeAt, nodeOf, occKeyOf } from "./graph";
import { trainKeys } from "./occupancy";
import { ALREADY_LOCKED_MESSAGE, lockedAt, lockRoute } from "./routeLock";
import { followsPreferred, isJunction } from "./routes";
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
 * why: refused while a train is on the removed part, too close to stop for
 * it, called on over it, or a crossing on it is still moving. Cancelling then
 * would leave a train with no signal to stop it, or unlock points under it.
 * What stays set must be a valid route, so some cuts are refused. With `lock`,
 * a train that is too close locks the removed part instead of refusing.
 */
export function cancelRoute(
	graph: RailGraph,
	state: SimState,
	at: Cell,
	approaching: (route: Route) => boolean,
	lock = false,
): CommandResult {
	const id = nodeAt(graph, at);
	const [route, another] = state.routes.filter((r) =>
		r.segs.some((s) => s.node === id),
	);
	if (!route) {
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
	const problem = leftoverProblem(graph, route, cut.from);
	if (problem) return failed(problem);
	const removed = { ...route, segs: route.segs.slice(cut.from, cut.to) };
	const trains = trainKeys(graph, state.trains);
	if (removed.segs.some((seg) => trains.has(occKeyOf(graph, seg)))) {
		return failed("A train is on that route.");
	}
	if (liesAheadOfCalledOnTrain(graph, state, removed)) {
		return failed("A train has been called on over that route.");
	}
	const tooClose = approaching(removed);
	if (tooClose && !lock) {
		return {
			ok: false,
			message: "A train is too close to that route to stop for it.",
			canLock: true,
		};
	}
	if (!tooClose && crossingChanging(graph, state, removed.segs)) {
		return failed("The level crossing on that route is still moving.");
	}
	for (const seg of removed.segs) clearCallingOnSignal(state, seg.node);
	splitRoute(state, route, cut);
	return tooClose ? lockRoute(state, removed) : { ok: true };
}
