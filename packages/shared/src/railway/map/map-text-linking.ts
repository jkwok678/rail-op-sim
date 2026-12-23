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

type Cell = readonly [number, number];

function stationPieceNeedsName(map: Map_, x: number, y: number): boolean {
	const track = map.getTrackAt(x, y);
	// why: a bridge is named without a platform.
	if (track?.data.kind === "bridgeUnderpass") return !track.getNamed();
	const piece = track?.hasPlatform() ? track : map.getConcourseAt(x, y);
	return piece !== null && !piece.getNamed();
}

/** why: a named location can sit on track that could take a platform, and its name goes to other named locations, not to stations. A bridge belongs to a station without a platform. */
function isStationPiece(map: Map_, x: number, y: number): boolean {
	const track = map.getTrackAt(x, y);
	return (
		track?.data.kind === "bridgeUnderpass" ||
		track?.hasPlatform() === true ||
		map.getConcourseAt(x, y) !== null
	);
}

function namedLocationNeedsName(map: Map_, x: number, y: number): boolean {
	return map.getNamedLocationAt(x, y)?.getNamed() === false;
}

function nameCell(map: Map_, x: number, y: number, linkedText: Text): void {
	const track = map.getTrackHasPlatformAt(x, y);
	const concourse = map.getConcourseAt(x, y);
	const namedLocation = map.getNamedLocationAt(x, y);
	const bridgeUnderpassTrack = map.getTrackAt(x, y);

	if (
		bridgeUnderpassTrack?.data.kind === "bridgeUnderpass" &&
		!bridgeUnderpassTrack.getNamed()
	) {
		bridgeUnderpassTrack.setText(linkedText);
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
}

function unnamedNeighbours(map: Map_, x: number, y: number): Cell[] {
	const grid = map.getImageSize();
	const needsName = isStationPiece(map, x, y)
		? stationPieceNeedsName
		: namedLocationNeedsName;
	return NEIGHBOR_CELLS.map(
		([dx, dy]): Cell => [x + dx * grid, y + dy * grid],
	).filter(([nx, ny]) => needsName(map, nx, ny));
}

export function linkLocalText(
	map: Map_,
	locationX: number,
	locationY: number,
	linkedText: Text,
): void {
	if (!map.checkElementExists(locationX, locationY)) return;

	// why: a list of cells rather than recursion, because one name can spread over a filled area of thousands of cells and overflow the stack.
	const pending: Cell[] = [[locationX, locationY]];
	for (let cell = pending.pop(); cell; cell = pending.pop()) {
		const [x, y] = cell;
		nameCell(map, x, y, linkedText);
		pending.push(...unnamedNeighbours(map, x, y));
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
