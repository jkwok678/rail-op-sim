import type { Service, Timetable, TimetableComment } from "./types";

/** why: RailOS keeps services and comments in one list, so anything that changes the list works on this and each comment holds its place. */
export type TimetableEntry =
	| { kind: "service"; service: Service }
	| { kind: "comment"; text: string };

/** why: `at` is the place among entries of the same kind, which is how the timetable stores them. */
export type PlacedEntry = TimetableEntry & { at: number };

/** why: an odd `above` in a hand-edited file ends up at the nearest place there is. */
export function entriesOf({
	services,
	comments = [],
}: Pick<Timetable, "services" | "comments">): PlacedEntry[] {
	const waiting = [...comments]
		.sort((a, b) => a.above - b.above)
		.map(({ text, above }, at) => ({
			above,
			entry: { kind: "comment" as const, text, at },
		}));
	const entries: PlacedEntry[] = [];
	let placed = 0;
	for (const [at, service] of services.entries()) {
		for (const { above, entry } of waiting.slice(placed)) {
			if (above > at) break;
			entries.push(entry);
			placed++;
		}
		entries.push({ kind: "service", service, at });
	}
	return [...entries, ...waiting.slice(placed).map(({ entry }) => entry)];
}

export function withEntries(
	{ comments: _, ...timetable }: Timetable,
	entries: readonly TimetableEntry[],
): Timetable {
	const services: Service[] = [];
	const comments: TimetableComment[] = [];
	for (const entry of entries) {
		if (entry.kind === "service") services.push(entry.service);
		else comments.push({ text: entry.text, above: services.length });
	}
	return {
		...timetable,
		services,
		...(comments.length > 0 ? { comments } : {}),
	};
}
