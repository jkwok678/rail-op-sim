import type { NamedElement, Text } from "../element";
import type { Track } from "../track/track";
import type { Map_ } from "./map";

/** why: whole cells with every edge included, so an area of one cell has equal edges. +Y is up. */
export interface MapArea {
	left: number;
	bottom: number;
	right: number;
	top: number;
}

export function areaBetween(
	x1: number,
	y1: number,
	x2: number,
	y2: number,
): MapArea {
	return {
		left: Math.min(x1, x2),
		bottom: Math.min(y1, y2),
		right: Math.max(x1, x2),
		top: Math.max(y1, y2),
	};
}

/** why: a label lies between cells, and counts as in the one it is drawn in. */
export function isInArea(area: MapArea, x: number, y: number): boolean {
	const cellX = Math.round(x);
	const cellY = Math.round(y);
	return (
		cellX >= area.left &&
		cellX <= area.right &&
		cellY >= area.bottom &&
		cellY <= area.top
	);
}

export function deleteCell(map: Map_, x: number, y: number): boolean {
	// why: deleting an element that still has its name takes the name from the whole station.
	const names = takeNamesOfCell(map, x, y);
	const deleted = map.deleteElement(x, y);
	// why: the first delete takes only a named location that sits on the track.
	if (map.getTrackAt(x, y)) map.deleteElement(x, y);
	if (names.size > 0) {
		const namesLeft = new Set(nameableElements(map).map((el) => el.getText()));
		for (const name of names) if (!namesLeft.has(name)) map.deleteText(name);
	}
	return deleted;
}

function takeNamesOfCell(map: Map_, x: number, y: number): Set<Text> {
	const names = new Set<Text>();
	for (const element of [map.getNamedElementAt(x, y), map.getTrackAt(x, y)]) {
		const name = element?.getText();
		if (!name) continue;
		names.add(name);
		element?.setText(null);
	}
	return names;
}

function nameableElements(map: Map_): NamedElement[] {
	const tracks: Track[] = [];
	map.forEachTrack((track) => {
		tracks.push(track);
	});
	return [...tracks, ...map.getNamedLocationList(), ...map.getConcourseList()];
}

/** why: goes through the elements, because an area dragged while zoomed out can hold a million empty cells. */
export function deleteArea(map: Map_, area: MapArea): void {
	const nameable = nameableElements(map).filter((element) =>
		isInArea(area, element.getLocationX(), element.getLocationY()),
	);
	const parapets = map
		.getParapetList()
		.filter((p) => isInArea(area, p.getLocationX(), p.getLocationY()));
	const namesTaken = new Set(nameable.map((element) => element.getText()));

	map.deferPreferredDirectionRevalidation(() => {
		// why: deleting an element that still has its name takes the name from the whole station.
		for (const element of nameable) element.setText(null);
		for (const element of [...nameable, ...parapets]) {
			deleteCell(map, element.getLocationX(), element.getLocationY());
		}
	});

	const namesLeft = new Set(nameableElements(map).map((el) => el.getText()));
	for (const text of [...map.getTextList()]) {
		if (namesLeft.has(text)) continue;
		if (
			namesTaken.has(text) ||
			isInArea(area, text.getLocationX(), text.getLocationY())
		) {
			map.deleteText(text);
		}
	}
}
