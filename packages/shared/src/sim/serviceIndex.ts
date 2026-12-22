import type { Service, Timetable } from "../railway/timetable/types";

/** why: looked up for every pending run on every step, so a scan of the timetable each time is the engine's largest cost. */
export type ServiceIndex = ReadonlyMap<string, Service>;

export function indexServices(timetable: Timetable): ServiceIndex {
	const index = new Map<string, Service>();
	for (const service of timetable.services) {
		// why: an imported timetable can repeat a ref, and the first one is the one that runs.
		if (!index.has(service.ref)) index.set(service.ref, service);
	}
	return index;
}
