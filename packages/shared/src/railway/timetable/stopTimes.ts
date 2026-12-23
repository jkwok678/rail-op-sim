import type { SimTime } from "./time";
import type { Action, Service } from "./types";

export const isLoneTime = (action: Action): boolean =>
	action.kind === "stop" &&
	(action.arrive === undefined || action.depart === undefined);

/** why: what only a train on the move can do next, by RailOS's own order of events. */
const needsMoving = (action: Action): boolean =>
	action.kind === "pass" ||
	action.kind === "finishExit" ||
	(action.kind === "stop" && !isLoneTime(action));

/** why: RailOS looks at the track a new train starts on. The timetable alone shows the same, since a train already at its first stop can only leave it. */
export function startsStanding({ actions, train }: Service): boolean {
	const [start, first, second] = actions;
	if (start?.kind !== "startNew" || !first) return true;
	if ((train?.startSpeedKmh ?? 0) > 0 || needsMoving(first)) return false;
	if (first.kind !== "stop" || !second) return true;
	return (
		needsMoving(second) ||
		(second.kind === "stop" && second.location !== first.location)
	);
}

export interface StopTimes {
	arrive: SimTime | null;
	depart: SimTime | null;
}

/**
 * why: a lone time can be stored under the wrong label, because a `.ttb` gives
 * it none. As in the engine, a lone time where the train already stands is its
 * departure, and anywhere else its arrival. In step with `actions`, and null
 * for an action that is not a stop.
 *
 * `takenOverAt` is where the service before left the train. Without it, a train
 * that starts standing is taken to be at its first stop.
 */
export function readStopTimes(
	service: Service,
	takenOverAt: string | null = null,
): (StopTimes | null)[] {
	const firstStop = service.actions.find((action) => action.kind === "stop");
	let standingAt =
		firstStop && startsStanding(service)
			? (takenOverAt ?? firstStop.location)
			: null;
	return service.actions.map((action) => {
		if (action.kind === "pass") standingAt = null;
		if (action.kind !== "stop") return null;
		const { arrive = null, depart = null, location } = action;
		if (!isLoneTime(action)) {
			standingAt = null;
			return { arrive, depart };
		}
		const time = arrive ?? depart;
		if (location === standingAt) {
			standingAt = null;
			return { arrive: null, depart: time };
		}
		standingAt = location;
		return { arrive: time, depart: null };
	});
}
