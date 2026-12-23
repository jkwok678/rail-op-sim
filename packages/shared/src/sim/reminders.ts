import type { LineMark } from "./log";
import type { Train } from "./types";

/**
 * why: RailOS `LogAction` (TrainUnit.cpp:5971) turns the first timetabled line of a chosen action
 * into a reminder, and clears it (6081) so a repeat of the service is not reminded. A `W` action
 * is never also a reminder, because setting one there is refused.
 */
export function markOf(
	train: Train,
	warned: boolean | undefined,
	index = train.working.index,
	departing = false,
): LineMark {
	if (warned) return true;
	const { ref } = train.working;
	const at = train.actionReminders.findIndex(
		// why: a stop with one time listed is a single reminder, so one set after the train arrived is still due at the departure.
		(r) => r.ref === ref && r.index === index && (departing || !r.departure),
	);
	if (at < 0) return false;
	train.actionReminders.splice(at, 1);
	return "reminder";
}
