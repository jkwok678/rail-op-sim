import {
	entriesOf,
	type PlacedEntry,
	type TimetableEntry,
	withEntries,
} from "./entries";
import { uniqueRef } from "./serviceRefs";
import {
	actionTime,
	type Service,
	type ServiceRef,
	type Timetable,
} from "./types";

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

export interface InsertedEntry {
	timetable: Timetable;
	/** why: where it went in the whole list. */
	at: number;
}

function withFreeRef(entry: TimetableEntry, services: Service[]) {
	if (entry.kind === "comment") return entry;
	const taken = new Set(services.map((s) => s.ref));
	const ref = nextFreeRef(entry.service.ref, taken);
	return { ...entry, service: { ...entry.service, ref } };
}

/** why: `above` is a place in the whole list, where a heading counts too. Null puts the entry at the end. */
export function insertEntryBelow(
	timetable: Timetable,
	above: number | null,
	entry: TimetableEntry,
): InsertedEntry {
	const entries: TimetableEntry[] = entriesOf(timetable);
	const at = above === null ? entries.length : above + 1;
	entries.splice(at, 0, withFreeRef(entry, timetable.services));
	return { timetable: withEntries(timetable, entries), at };
}

/** why: an entry swaps with whatever is next to it, so passing a heading moves a service into another section. */
export function moveEntry(
	timetable: Timetable,
	from: number,
	direction: -1 | 1,
): Timetable {
	const entries = entriesOf(timetable);
	const to = from + direction;
	if (from < 0 || to < 0 || to >= entries.length) return timetable;
	entries.splice(to, 0, ...entries.splice(from, 1));
	return withEntries(timetable, entries);
}

export type ServiceOrder = "timetable" | "reference" | "time";

export interface PlacedService {
	service: Service;
	/** why: where it is stored. Two loaded services can share a reference, so an edit from a sorted list must name the place. */
	at: number;
}

/** why: by character code, as RailOS sorts, so the order does not change with the reader's language. */
function compare<T extends string | number>(a: T, b: T): number {
	if (a === b) return 0;
	return a < b ? -1 : 1;
}

function startOf({ actions: [first] }: Service): number {
	const time = first ? actionTime(first) : null;
	return time ?? Number.POSITIVE_INFINITY;
}

const COMPARE: Record<ServiceOrder, (a: Service, b: Service) => number> = {
	timetable: () => 0,
	reference: (a, b) => compare(a.ref, b.ref),
	time: (a, b) => compare(startOf(a), startOf(b)),
};

export function servicesInOrder(
	services: readonly Service[],
	order: ServiceOrder,
): PlacedService[] {
	return services
		.map((service, at) => ({ service, at }))
		.sort((a, b) => COMPARE[order](a.service, b.service));
}

/** why: RailOS shows comments first in a sorted list, since a heading means nothing once its services have moved. */
export function entriesInOrder(
	timetable: Timetable,
	order: ServiceOrder,
): PlacedEntry[] {
	const entries = entriesOf(timetable);
	if (order === "timetable") return entries;
	return [
		...entries.filter((entry) => entry.kind === "comment"),
		...servicesInOrder(timetable.services, order).map((placed) => ({
			kind: "service" as const,
			...placed,
		})),
	];
}
