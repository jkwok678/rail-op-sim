import type { NamedElement, Text } from "../element";
import {
	type Turn,
	turnLink,
	turnParapet,
	turnTrack,
} from "../track/pieceTurns";
import { Track } from "../track/track";
import type { Point } from "../types";
import type { Map_ } from "./map";
import {
	addSavedContents,
	type SerializedMap,
	type SerializedNamedElement,
	type SerializedText,
	type SerializedTrack,
	serializeMap,
} from "./map-serialization";
import { pictureSize } from "./pictureSize";
import {
	distinctImages,
	InvalidPictureError,
	type Picture,
	pictureTotalProblem,
	type SerializedPictures,
	serializePictures,
} from "./pictures";

/** why: whole cells with every edge included, so an area of one cell has equal edges. +Y is up. */
export interface MapArea {
	left: number;
	bottom: number;
	right: number;
	top: number;
}

/** why: plain data that shares only images with a map, and those never change, so it outlives edits and can be sent as JSON. */
export interface MapPiece {
	width: number;
	height: number;
	/** why: a whole saved map, so the loader and the file schema take it as it is; positions count from the bottom left cell. */
	contents: SerializedMap;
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

/** why: only a picture wholly inside goes with an area, as in RailOS, so work on the track leaves a large one beneath it alone. */
function isPictureInArea(area: MapArea, picture: Picture): boolean {
	const { width, height } = pictureSize(picture.image);
	const left = picture.getLocationX();
	const top = picture.getLocationY();
	return (
		left >= area.left - 0.5 &&
		left + width <= area.right + 0.5 &&
		top - height >= area.bottom - 0.5 &&
		top <= area.top + 0.5
	);
}

/** why: a named location on track goes first and leaves the track, as it is what the author sees on top. */
export function deleteTopElement(map: Map_, x: number, y: number): boolean {
	const element = map.getNamedElementAt(x, y);
	const name = element?.getText();
	// why: deleting an element that still has its name takes the name from the whole station.
	if (name) element?.setText(null);
	const deleted = map.deleteElement(x, y);
	if (name && !nameableElements(map).some((el) => el.getText() === name)) {
		map.deleteText(name);
	}
	return deleted;
}

export function deleteCell(map: Map_, x: number, y: number): boolean {
	const deleted = deleteTopElement(map, x, y);
	if (map.getTrackAt(x, y)) deleteTopElement(map, x, y);
	return deleted;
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

	for (const picture of [...map.getPictures()]) {
		if (isPictureInArea(area, picture)) map.deletePicture(picture);
	}
}

/** why: null leaves what each track has. */
export interface AreaValues {
	speed: number | null;
	length: number | null;
}

function forEachTrackIn(
	map: Map_,
	area: MapArea,
	fn: (track: Track) => void,
): void {
	map.forEachTrack((track) => {
		if (isInArea(area, track.getLocationX(), track.getLocationY())) fn(track);
	});
}

export function setAreaValues(
	map: Map_,
	area: MapArea,
	{ speed, length }: AreaValues,
): void {
	forEachTrackIn(map, area, (track) => {
		// why: the setters for the second rail ignore a track that has only one.
		if (speed !== null) {
			track.setTrackMainSpeed(speed);
			track.setTrackSecondarySpeed(speed);
		}
		if (length !== null) {
			track.setTrackMainLength(length);
			track.setTrackSecondaryLength(length);
		}
	});
}

function allowEveryRoute(track: Track): void {
	// why: a track refuses every pair it cannot carry, which keeps one-way track one-way.
	for (let entry = 0; entry <= 8; entry++) {
		for (let exit = 0; exit <= 8; exit++) {
			track.addPreferredDirection(entry, exit);
		}
	}
}

/** why: the check afterwards removes what cannot be followed, such as routes that meet head on, as any later edit would. */
export function allowBothDirections(map: Map_, area: MapArea): void {
	map.deferPreferredDirectionRevalidation(() => {
		forEachTrackIn(map, area, (track) => {
			allowEveryRoute(track);
			// why: the two ends of a portal are one piece of track, and a route into one that cannot leave the other is broken.
			const partner = track.getOtherLinkedTrack();
			if (partner) allowEveryRoute(partner);
		});
	});
}

function savedNamedElements(saved: SerializedMap): SerializedNamedElement[] {
	return [...saved.tracks, ...saved.namedLocations, ...saved.concourses];
}

function textIndexes(
	elements: readonly SerializedNamedElement[],
): Set<number | undefined> {
	return new Set(elements.map((element) => element.textIndex));
}

export function copyArea(
	map: Map_,
	area: MapArea,
	{ names }: { names: boolean },
): MapPiece {
	const saved = serializeMap(map);
	const inside = ({ x, y }: Point) => isInArea(area, x, y);
	const contents: SerializedMap = {
		version: saved.version,
		imageSize: saved.imageSize,
		tracks: saved.tracks.filter(inside),
		namedLocations: saved.namedLocations.filter(inside),
		concourses: saved.concourses.filter(inside),
		parapets: saved.parapets.filter(inside),
		texts: [],
	};
	const pictures = map
		.getPictures()
		.filter((picture) => isPictureInArea(area, picture));
	if (pictures.length > 0) contents.pictures = serializePictures(pictures);
	const elements = savedNamedElements(contents);

	const namesOnMap = textIndexes(savedNamedElements(saved));
	const namesInside = textIndexes(elements);
	const newTextIndex = new Map<number | undefined, number>();
	saved.texts.forEach((text, index) => {
		const kept = namesOnMap.has(index)
			? names && namesInside.has(index)
			: inside(text);
		if (kept) newTextIndex.set(index, contents.texts.push(text) - 1);
	});

	for (const element of elements) {
		const textIndex = newTextIndex.get(element.textIndex);
		if (textIndex === undefined) delete element.textIndex;
		else element.textIndex = textIndex;
	}
	for (const track of contents.tracks) {
		if (!track.linkedTo) continue;
		const [x, y] = track.linkedTo;
		if (inside({ x, y })) track.linkedTo = [x - area.left, y - area.bottom];
		else delete track.linkedTo;
	}
	for (const item of [
		...elements,
		...contents.parapets,
		...contents.texts,
		...(contents.pictures?.places ?? []),
	]) {
		item.x -= area.left;
		item.y -= area.bottom;
	}

	return {
		width: area.right - area.left + 1,
		height: area.top - area.bottom + 1,
		contents,
	};
}

function stationNames({ contents }: MapPiece): Set<string> {
	const used = textIndexes(savedNamedElements(contents));
	return new Set(
		contents.texts
			.filter((_, index) => used.has(index))
			.map((text) => text.readableText),
	);
}

function takeNamesOff(
	map: Map_,
	names: ReadonlySet<string>,
): Map<NamedElement, string> {
	const nameTaken = new Map<NamedElement, string>();
	for (const element of nameableElements(map)) {
		const text = element.getText();
		if (!text || !names.has(text.getReadableText())) continue;
		nameTaken.set(element, text.getReadableText());
		element.setText(null);
		map.deleteText(text);
	}
	return nameTaken;
}

/** why: a name goes from cell to cell, so each element named may let the next one be named too. */
function spreadNames(
	elements: readonly NamedElement[],
	tryToName: (element: NamedElement) => void,
): void {
	let unnamed = elements.filter((element) => !element.getNamed());
	for (;;) {
		for (const element of unnamed) {
			// why: naming one can name the rest of its station, which must not then be asked about the next station.
			if (!element.getNamed()) tryToName(element);
		}
		const left = unnamed.filter((element) => !element.getNamed());
		if (left.length === unnamed.length) return;
		unnamed = left;
	}
}

/** why: the element's own cell too, because a named location and the track under it can both hold the name. */
const TOUCHING_CELLS = [
	[0, 0],
	[0, 1],
	[0, -1],
	[1, 0],
	[-1, 0],
] as const;

function touchingLabel(
	map: Map_,
	element: NamedElement,
	name: string | undefined,
): Text | null {
	for (const [dx, dy] of TOUCHING_CELLS) {
		const x = element.getLocationX() + dx;
		const y = element.getLocationY() + dy;
		for (const near of [map.getNamedElementAt(x, y), map.getTrackAt(x, y)]) {
			const text = near?.getText();
			if (text && text.getReadableText() === name) return text;
		}
	}
	return null;
}

function takesNameOfNeighbour(element: NamedElement): boolean {
	return !(element instanceof Track) || element.hasPlatform();
}

export function areaOfPiece(
	{ width, height }: MapPiece,
	{ x, y }: Point,
): MapArea {
	return { left: x, bottom: y, right: x + width - 1, top: y + height - 1 };
}

/** why: the map refuses the picture that is too much, but by then the rest of the piece is on it. */
function checkPicturesFit(
	map: Map_,
	{ contents: { pictures } }: MapPiece,
	area: MapArea,
): void {
	if (!pictures) return;
	const staying = map
		.getPictures()
		.filter((picture) => !isPictureInArea(area, picture))
		.map((picture) => picture.image);
	const problem = pictureTotalProblem(
		distinctImages([...staying, ...pictures.images]),
	);
	if (problem) throw new InvalidPictureError(problem);
}

/** why: a move must delete and place inside one deferPreferredDirectionRevalidation, as moveArea does, or the track around the gap loses its directions before the piece fills it. */
export function placePiece(map: Map_, piece: MapPiece, at: Point): void {
	const area = areaOfPiece(piece, at);
	checkPicturesFit(map, piece, area);
	map.deferPreferredDirectionRevalidation(() => {
		deleteArea(map, area);
		const nameTaken = takeNamesOff(map, stationNames(piece));
		addSavedContents(piece.contents, map, at);

		// why: two places cannot share a name, but the rest of a station that the piece still touches is the same place.
		spreadNames([...nameTaken.keys()], (element) => {
			element.setText(touchingLabel(map, element, nameTaken.get(element)));
		});
		const placed = nameableElements(map).filter(
			(element) =>
				takesNameOfNeighbour(element) &&
				isInArea(area, element.getLocationX(), element.getLocationY()),
		);
		spreadNames(placed, (element) => {
			map.linkNewElementToText(element.getLocationX(), element.getLocationY());
		});
	});
}

type Size = Pick<MapPiece, "width" | "height">;

/** why: +Y is up here and down in the link grid, so these cannot share the table of turnLink. */
const TURN_POINT: Record<Turn, (point: Point, size: Size) => Point> = {
	mirror: ({ x, y }, { width }) => ({ x: width - 1 - x, y }),
	flip: ({ x, y }, { height }) => ({ x, y: height - 1 - y }),
	right: ({ x, y }, { width }) => ({ x: y, y: width - 1 - x }),
	left: ({ x, y }, { height }) => ({ x: height - 1 - y, y: x }),
	half: ({ x, y }, { width, height }) => ({
		x: width - 1 - x,
		y: height - 1 - y,
	}),
};

/** why: both count from the bottom left cell, that of the piece before the turn and that of the piece after it. */
export function turnPoint(point: Point, size: Size, turn: Turn): Point {
	return TURN_POINT[turn](point, size);
}

/** why: the map draws two pixels to a point, on cells of 32 pixels. */
const POINTS_PER_CELL = 16;

/** why: only the canvas knows the real width, so this is RailOS's estimate: half the font height for each letter. */
function labelWidth({ readableText, font }: SerializedText): number {
	return (readableText.length * font.pointSize) / 2 / POINTS_PER_CELL;
}

/** why: a label stays horizontal and grows right from its position, so its middle is what turns with the area. */
function turnLabel(
	text: SerializedText,
	size: Size,
	turn: Turn,
): SerializedText {
	const half = labelWidth(text) / 2;
	const middle = turnPoint({ x: text.x + half, y: text.y }, size, turn);
	return { ...text, x: middle.x - half, y: middle.y };
}

/** why: the picture itself is not turned, so its middle is what turns with the area, as in RailOS. */
function turnPictures(
	{ images, places }: SerializedPictures,
	size: Size,
	turn: Turn,
): SerializedPictures {
	return {
		images,
		places: places.map((place) => {
			const image = images[place.image];
			if (!image) return place;
			const { width, height } = pictureSize(image);
			const middle = turnPoint(
				{ x: place.x + width / 2, y: place.y - height / 2 },
				size,
				turn,
			);
			return {
				...place,
				x: middle.x - width / 2,
				y: middle.y + height / 2,
			};
		}),
	};
}

function turnSavedTrack(
	track: SerializedTrack,
	size: Size,
	turn: Turn,
): SerializedTrack {
	const { data, swapsRails } = turnTrack(track.data, turn);
	const turned = { ...track, ...turnPoint(track, size, turn), data };
	if (swapsRails) {
		turned.mainSpeed = track.secondarySpeed;
		turned.mainLength = track.secondaryLength;
		turned.secondarySpeed = track.mainSpeed;
		turned.secondaryLength = track.mainLength;
	}
	if (track.linkedTo) {
		const [x, y] = track.linkedTo;
		const partner = turnPoint({ x, y }, size, turn);
		turned.linkedTo = [partner.x, partner.y];
	}
	if (track.preferredDirections) {
		turned.preferredDirections = track.preferredDirections.map(
			({ entry, exit }) => ({
				entry: turnLink(entry, turn),
				exit: turnLink(exit, turn),
			}),
		);
	}
	return turned;
}

export function turnPiece(piece: MapPiece, turn: Turn): MapPiece {
	const { width, height, contents } = piece;
	const turnPlace = <T extends Point>(item: T): T => ({
		...item,
		...turnPoint(item, piece, turn),
	});
	const isQuarter = turn === "left" || turn === "right";
	return {
		width: isQuarter ? height : width,
		height: isQuarter ? width : height,
		contents: {
			...contents,
			tracks: contents.tracks.map((track) =>
				turnSavedTrack(track, piece, turn),
			),
			namedLocations: contents.namedLocations.map(turnPlace),
			concourses: contents.concourses.map(turnPlace),
			parapets: contents.parapets.map((parapet) => ({
				...turnPlace(parapet),
				type: turnParapet(parapet.type, turn),
			})),
			texts: contents.texts.map((text) => turnLabel(text, piece, turn)),
			...(contents.pictures && {
				pictures: turnPictures(contents.pictures, piece, turn),
			}),
		},
	};
}

/** why: the piece is taken before anything is deleted, so an area may move onto part of itself. One turned on the way is passed in. */
export function moveArea(
	map: Map_,
	area: MapArea,
	to: Point,
	piece: MapPiece = copyArea(map, area, { names: true }),
): void {
	map.deferPreferredDirectionRevalidation(() => {
		deleteArea(map, area);
		placePiece(map, piece, to);
	});
}

/** why: the label of a station goes with the station, wherever it lies, so only other labels count. */
export function countPieces(
	map: Map_,
	area: MapArea,
	except: MapArea | null = null,
): number {
	const nameable = nameableElements(map);
	const names = new Set(nameable.map((element) => element.getText()));
	const labels = map.getTextList().filter((text) => !names.has(text));
	const pieces = [...nameable, ...map.getParapetList(), ...labels].filter(
		(piece) => {
			const x = piece.getLocationX();
			const y = piece.getLocationY();
			return isInArea(area, x, y) && !(except && isInArea(except, x, y));
		},
	);
	const pictures = map
		.getPictures()
		.filter(
			(picture) =>
				isPictureInArea(area, picture) &&
				!(except && isPictureInArea(except, picture)),
		);
	return pieces.length + pictures.length;
}
