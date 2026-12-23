import { uniqueRef } from "./serviceRefs";
import type { Service, ServiceRef, Timetable } from "./types";

/** why: a copy of 1A01 is most likely the next train, so it counts up as a repeat does, wrapping at 100. */
function nextFreeRef(
	ref: ServiceRef,
	taken: ReadonlySet<ServiceRef>,
): ServiceRef {
	if (!taken.has(ref)) return ref;
	const digits = /\d\d$/.exec(ref)?.[0];
	if (digits === undefined) return uniqueRef(ref, taken);
	const stem = ref.slice(0, -2);
	for (let step = 1; step < 100; step++) {
		const number = (Number(digits) + step) % 100;
		const candidate = stem + String(number).padStart(2, "0");
		if (!taken.has(candidate)) return candidate;
	}
	return uniqueRef(ref, taken);
}

export interface InsertedService {
	timetable: Timetable;
	/** why: it differs from the one asked for when that was taken. */
	ref: ServiceRef;
}

export function insertServiceBelow(
	timetable: Timetable,
	above: ServiceRef | null,
	service: Service,
): InsertedService {
	const services = [...timetable.services];
	const ref = nextFreeRef(service.ref, new Set(services.map((s) => s.ref)));
	const found = services.findIndex((s) => s.ref === above);
	services.splice(found < 0 ? services.length : found + 1, 0, {
		...service,
		ref,
	});
	return { timetable: { ...timetable, services }, ref };
}

export function moveService(
	timetable: Timetable,
	ref: ServiceRef,
	direction: -1 | 1,
): Timetable {
	const services = [...timetable.services];
	const from = services.findIndex((s) => s.ref === ref);
	const to = from + direction;
	if (from < 0 || to < 0 || to >= services.length) return timetable;
	services.splice(to, 0, ...services.splice(from, 1));
	return { ...timetable, services };
}
