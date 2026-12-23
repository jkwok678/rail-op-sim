import type { SerializedMap } from "../railway/map/map-serialization";

/** why: placing a piece adds its contents at the end of the map's lists, so two equal maps can list and number the same things differently. */
export function unorderedMap(saved: SerializedMap) {
	const labelled = <T extends { textIndex?: number }>(element: T) => ({
		...element,
		textIndex: undefined,
		label:
			element.textIndex === undefined ? null : saved.texts[element.textIndex],
	});
	const sorted = (items: readonly unknown[]) =>
		items.map((item) => JSON.stringify(item)).sort();
	return {
		tracks: sorted(saved.tracks.map(labelled)),
		namedLocations: sorted(saved.namedLocations.map(labelled)),
		concourses: sorted(saved.concourses.map(labelled)),
		parapets: sorted(saved.parapets),
		texts: sorted(saved.texts),
	};
}
