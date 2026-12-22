import type { Cell } from "../railway/timetable/types";
import { clearCallingOnSignal, liesAheadOfCalledOnTrain } from "./callingOn";
import { crossingChanging } from "./crossings";
import type { RailGraph } from "./graph";
import { nodeAt, occKeyOf } from "./graph";
import { trainKeys } from "./occupancy";
import type { CommandResult, Route, SimState } from "./types";

const failed = (message: string): { ok: false; message: string } => ({
	ok: false,
	message,
});

/**
 * why: refused while a train is on the route, too close to stop for it, called
 * on over it, or a crossing on it is still moving. Cancelling then would leave
 * a train with no signal to stop it, or unlock points under it.
 */
export function cancelRoute(
	graph: RailGraph,
	state: SimState,
	at: Cell,
	approaching: (route: Route) => boolean,
): CommandResult {
	const id = nodeAt(graph, at);
	const [route, another] = state.routes.filter((r) =>
		r.segs.some((s) => s.node === id),
	);
	if (!route) return failed("There is no route there.");
	// why: a flyover can carry a route on each level, and a cell does not say which one was meant.
	if (another) {
		return failed(
			"Two routes cross there. Cancel one from elsewhere along it.",
		);
	}
	const trains = trainKeys(graph, state.trains);
	if (route.segs.some((seg) => trains.has(occKeyOf(graph, seg)))) {
		return failed("A train is on that route.");
	}
	if (liesAheadOfCalledOnTrain(graph, state, route)) {
		return failed("A train has been called on over that route.");
	}
	if (approaching(route)) {
		return failed("A train is too close to that route to stop for it.");
	}
	if (crossingChanging(graph, state, route.segs)) {
		return failed("The level crossing on that route is still moving.");
	}
	for (const seg of route.segs) clearCallingOnSignal(state, seg.node);
	state.routes.splice(state.routes.indexOf(route), 1);
	return { ok: true };
}
