import type { SimTime } from "./time";
import type { Action, Service } from "./types";

/** why: 95:59 is the last minute RailOS accepts, and our times may hold seconds within it. */
const END_OF_TIMES: SimTime = 96 * 60 * 60;

export type ShiftResult =
	| { ok: true; service: Service }
	/** why: the time as booked before the shift, which is the one the author can see. */
	| { ok: false; time: SimTime };

function bookedTimes(action: Action): SimTime[] {
	if ("time" in action) return [action.time];
	if (action.kind !== "stop") return [];
	return [action.arrive, action.depart].filter((time) => time !== undefined);
}

export function shiftAction(action: Action, seconds: number): Action {
	if ("time" in action) return { ...action, time: action.time + seconds };
	if (action.kind !== "stop") return action;
	const { arrive, depart } = action;
	return {
		...action,
		...(arrive !== undefined && { arrive: arrive + seconds }),
		...(depart !== undefined && { depart: depart + seconds }),
	};
}

/** why: all or nothing, as in RailOS, because moving only some times would change the journey. */
export function shiftService(service: Service, seconds: number): ShiftResult {
	const outOfRange = service.actions.flatMap(bookedTimes).find((time) => {
		const shifted = time + seconds;
		return shifted < 0 || shifted >= END_OF_TIMES;
	});
	if (outOfRange !== undefined) return { ok: false, time: outOfRange };
	return {
		ok: true,
		service: {
			...service,
			actions: service.actions.map((action) => shiftAction(action, seconds)),
		},
	};
}
