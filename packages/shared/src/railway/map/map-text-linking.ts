import type { Text } from "../element";
import type { Map_ } from "./map";

const CELL_ABOVE: readonly [number, number] = [0, 1];
const CELL_BELOW: readonly [number, number] = [0, -1];
const CELL_RIGHT: readonly [number, number] = [1, 0];
const CELL_LEFT: readonly [number, number] = [-1, 0];
const NEIGHBOR_CELLS: readonly (readonly [number, number])[] = [
	CELL_ABOVE,
	CELL_BELOW,
	CELL_RIGHT,
	CELL_LEFT,
];

function tryLinkTrackOrConcourseOrBridge(
	map: Map_,
	x: number,
	y: number,
	linkedText: Text,
): void {
	const trackTemp = map.getTrackHasPlatformAt(x, y);
	const concourseTemp = map.getConcourseAt(x, y);
	const bridgeTemp = map.getTrackAt(x, y);

	if (trackTemp) {
		if (trackTemp.hasPlatform() && !trackTemp.getNamed()) {
			linkLocalText(map, x, y, linkedText);
		}
	} else if (concourseTemp) {
		if (!concourseTemp.getNamed()) {
			linkLocalText(map, x, y, linkedText);
		}
	}

	// why: a bridge is named without a platform, so the platform-gated branch above does not cover it.
	if (bridgeTemp && bridgeTemp.data.kind === "bridgeUnderpass") {
		if (!bridgeTemp.getNamed()) {
			linkLocalText(map, x, y, linkedText);
		}
	}
}

function tryLinkNamedLocationNeighbor(
	map: Map_,
	x: number,
	y: number,
	linkedText: Text,
): void {
	if (!map.checkElementExists(x, y)) return;
	const nl = map.getNamedLocationAt(x, y);
	if (nl && !nl.getNamed()) {
		linkLocalText(map, x, y, linkedText);
	}
}

export function linkLocalText(
	map: Map_,
	locationX: number,
	locationY: number,
	linkedText: Text,
): void {
	if (!map.checkElementExists(locationX, locationY)) return;

	const trackHere = map.getTrackAt(locationX, locationY);
	// why: a named location can sit on track that could take a platform, and its name goes to other named locations, not to stations. A bridge belongs to a station without a platform.
	const track =
		trackHere?.hasPlatform() || trackHere?.data.kind === "bridgeUnderpass"
			? trackHere
			: null;
	const concourse = map.getConcourseAt(locationX, locationY);
	const namedLocation = map.getNamedLocationAt(locationX, locationY);
	const bridgeUnderpassTrack = map.getTrackAt(locationX, locationY);

	if (
		bridgeUnderpassTrack &&
		bridgeUnderpassTrack.data.kind === "bridgeUnderpass"
	) {
		if (!bridgeUnderpassTrack.getNamed()) {
			bridgeUnderpassTrack.setText(linkedText);
		}
	}
	if (track?.hasPlatform()) {
		track.setText(linkedText);
	}
	if (concourse && !concourse.getNamed()) {
		concourse.setText(linkedText);
	}
	if (namedLocation && !namedLocation.getNamed()) {
		namedLocation.setText(linkedText);
	}

	const grid = map.getImageSize();

	if (track || concourse) {
		for (const [dx, dy] of NEIGHBOR_CELLS) {
			if (
				map.checkElementExists(locationX + dx * grid, locationY + dy * grid)
			) {
				tryLinkTrackOrConcourseOrBridge(
					map,
					locationX + dx * grid,
					locationY + dy * grid,
					linkedText,
				);
			}
		}
	} else {
		for (const [dx, dy] of NEIGHBOR_CELLS) {
			tryLinkNamedLocationNeighbor(
				map,
				locationX + dx * grid,
				locationY + dy * grid,
				linkedText,
			);
		}
	}
}

export function deleteTextFromAllElements(map: Map_, textToDelete: Text): void {
	// why: a hardcoded kind list drifts from the tracks the map actually stores.
	map.forEachTrack((el) => {
		if (el.getText() === textToDelete) {
			el.setText(null);
		}
	});

	for (const el of map.getNamedLocationList()) {
		if (el.getText() === textToDelete) {
			el.setText(null);
		}
	}

	for (const el of map.getConcourseList()) {
		if (el.getText() === textToDelete) {
			el.setText(null);
		}
	}
}

function collectNeighbourTexts(
	map: Map_,
	locationX: number,
	locationY: number,
	isNamedLocation: boolean,
): Text[] {
	const grid = map.getImageSize();
	const surroundingTextList: Text[] = [];

	for (const [dx, dy] of NEIGHBOR_CELLS) {
		const nx = locationX + dx * grid;
		const ny = locationY + dy * grid;

		if (isNamedLocation) {
			const neighbour = map.getNamedLocationAt(nx, ny);
			if (neighbour?.getNamed()) {
				const t = neighbour.getText();
				if (t) surroundingTextList.push(t);
			}
		} else {
			const trackNeighbour = map.getTrackAt(nx, ny);
			const concourseNeighbour = map.getConcourseAt(nx, ny);
			if (trackNeighbour?.getNamed()) {
				const t = trackNeighbour.getText();
				if (t) surroundingTextList.push(t);
			} else if (concourseNeighbour?.getNamed()) {
				const t = concourseNeighbour.getText();
				if (t) surroundingTextList.push(t);
			}
		}
	}

	// why: a station several cells across puts the same label on more than one side.
	return [...new Set(surroundingTextList)];
}

function chooseText(map: Map_, texts: readonly Text[]): Text | null {
	const names = texts.map((t) => t.getReadableText());
	const chosen =
		new Set(names).size === 1
			? names[0]
			: map.getTextSelectionPrompt()?.(names);
	// why: when two labels read the same, the later one wins, matching the historical picker.
	return (
		[...texts].reverse().find((t) => t.getReadableText() === chosen) ?? null
	);
}

export function linkNewElementToText(
	map: Map_,
	locationX: number,
	locationY: number,
): void {
	const namedLocation = map.getNamedLocationAt(locationX, locationY);
	const surroundingTextList = collectNeighbourTexts(
		map,
		locationX,
		locationY,
		namedLocation !== null,
	);

	if (surroundingTextList.length === 0) return;

	// why: between two names with no choice made, the new element stays unnamed; the names beside it belong to other elements.
	const textToLink = chooseText(map, surroundingTextList);
	if (textToLink) linkLocalText(map, locationX, locationY, textToLink);
}

export function changeDeleteText(
	map: Map_,
	readableBit: string,
	ok: boolean,
	text: Text,
): void {
	let t = readableBit;
	if (t.startsWith(" ")) t = "";
	if (t !== "" && ok) {
		text.setReadableText(t);
	} else {
		deleteTextFromAllElements(map, text);
		map.deleteText(text);
	}
}
