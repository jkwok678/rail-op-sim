import { describe, expect, it } from "vitest";
import {
	beginRecording,
	endRecording,
	redoEntries,
	undoEntries,
} from "../effect-journal";
import { StraightType } from "../enums";
import { Map_ } from "../map";
import {
	areaBetween,
	copyArea,
	countPieces,
	deleteArea,
	type MapArea,
	moveArea,
	placePiece,
	turnPiece,
} from "../map/area";
import { parseSerializedMap } from "../map/map-schema";
import { serializeMap } from "../map/map-serialization";
import { createPictureImage } from "../map/pictures";
import { TURNS, type Turn } from "../track/pieceTurns";
import { createTrackData } from "../track/track-factory";
import { pngFile } from "./picture-files.fixture";
import { defined } from "./test-helpers";

const COPY = { names: false };
const MB = 1024 * 1024;

/** 2 cells by 1. */
const WIDE = createPictureImage("wide", pngFile(32, 16));
/** 1.5 cells by 0.5, so that its middle is not in the middle of a cell. */
const SMALL = createPictureImage("small", pngFile(24, 8));
const DAMAGED = createPictureImage("damaged", pngFile(0, 0));
const LARGE = [0, 1, 2, 3, 4, 5].map((seed) =>
	createPictureImage(`large${seed}`, pngFile(16, 16, { seed, size: 2 * MB })),
);

/** Four cells by two, from (0, 0). */
const AREA = areaBetween(0, 0, 3, 1);

function newMap(): Map_ {
	const map = new Map_();
	map.setImageSize(1);
	return map;
}

const addStraight = (map: Map_, x: number, y: number) =>
	map.addTrack(createTrackData("straight", StraightType.STRAIGHTH), x, y);

const pictures = (map: Map_) =>
	map
		.getPictures()
		.map((p) => [p.image.name, p.getLocationX(), p.getLocationY()]);

function record(edit: () => void) {
	beginRecording();
	edit();
	return endRecording();
}

const isTaken = (area: MapArea, x: number, y: number, image = WIDE) => {
	const map = newMap();
	map.addPicture(image, x, y);
	const count = countPieces(map, area);
	const copied = copyArea(map, area, COPY).contents.pictures?.places.length;
	deleteArea(map, area);
	const deleted = 1 - map.getPictures().length;
	expect([copied ?? 0, deleted]).toEqual([count, count]);
	return count === 1;
};

describe("a picture and an area", () => {
	it.each([
		["at the top left edge", -0.5, 1.5, true],
		["at the bottom right edge", 1.5, 0.5, true],
		["a pixel over the left", -0.5625, 1, false],
		["a pixel over the right", 1.5625, 1, false],
		["a pixel over the top", 0, 1.5625, false],
		["a pixel over the bottom", 0, 0.4375, false],
	])("is taken only when wholly inside: %s", (_, x, y, taken) => {
		expect(isTaken(AREA, x, y)).toBe(taken);
	});

	it("larger than the area is left", () => {
		expect(isTaken(areaBetween(0, 0, 0, 0), -0.5, 0.5)).toBe(false);
	});

	it("counts as its top left corner when its size cannot be read", () => {
		expect(isTaken(AREA, 3.4, 0, DAMAGED)).toBe(true);
		expect(isTaken(AREA, 3.5, 0, DAMAGED)).toBe(false);
		expect(isTaken(areaBetween(4, 0, 4, 1), 3.5, 0, DAMAGED)).toBe(true);
	});

	it("is not counted where a cut takes it from", () => {
		const map = newMap();
		map.addPicture(WIDE, 0, 1);
		expect(countPieces(map, areaBetween(0, 0, 9, 9), AREA)).toBe(0);
		expect(countPieces(map, areaBetween(0, 0, 9, 9))).toBe(1);
	});
});

describe("copying and moving pictures", () => {
	it("copies only the images of the pictures inside, each once", () => {
		const map = newMap();
		map.addPicture(DAMAGED, 9, 9);
		map.addPicture(SMALL, 0, 1);
		map.addPicture(WIDE, 0, 1);
		map.addPicture(SMALL, 1, 1);
		const { contents } = copyArea(map, AREA, COPY);
		expect(contents.pictures).toEqual({
			images: [SMALL, WIDE],
			places: [
				{ image: 0, x: 0, y: 1 },
				{ image: 1, x: 0, y: 1 },
				{ image: 0, x: 1, y: 1 },
			],
		});
		expect(() => parseSerializedMap(contents)).not.toThrow();
	});

	it("leaves pictures out of a piece that has none", () => {
		const map = newMap();
		map.addPicture(WIDE, 9, 9);
		expect(copyArea(map, AREA, COPY).contents).not.toHaveProperty("pictures");
	});

	it("replaces a picture wholly under the piece, and leaves one partly under it", () => {
		const map = newMap();
		addStraight(map, 0, 0);
		map.addPicture(WIDE, 10, 1);
		map.addPicture(WIDE, 13, 1);
		placePiece(map, copyArea(map, AREA, COPY), { x: 10, y: 0 });
		expect(pictures(map)).toEqual([["wide", 13, 1]]);
		expect(map.hasTrackAt(10, 0)).toBe(true);
	});

	it("moves with the track onto part of itself, and undoes in one step", () => {
		const map = newMap();
		addStraight(map, 0, 0);
		map.addPicture(WIDE, 0.25, 1);
		map.addPicture(WIDE, 3, 1);
		const before = serializeMap(map);
		const entries = record(() => moveArea(map, AREA, { x: 1, y: 1 }));
		expect(pictures(map)).toEqual([
			["wide", 3, 1],
			["wide", 1.25, 2],
		]);
		expect(map.hasTrackAt(1, 1)).toBe(true);
		const after = serializeMap(map);
		undoEntries(map, entries);
		expect(serializeMap(map)).toEqual(before);
		redoEntries(map, entries);
		expect(serializeMap(map)).toEqual(after);
	});
});

describe("turning pictures", () => {
	/** Cells 4 by 2, with the picture's middle at (0.75, 0.75) from the bottom left cell. */
	const piece = () => {
		const map = newMap();
		map.addPicture(SMALL, 0, 1);
		return copyArea(map, AREA, COPY);
	};

	it.each<[Turn, number, number]>([
		["mirror", 2.25, 0.75],
		["flip", 0.75, 0.25],
		["half", 2.25, 0.25],
		["right", 0.75, 2.25],
		["left", 0.25, 0.75],
	])(
		"%s takes its middle with the area, and does not turn it",
		(turn, x, y) => {
			const { contents } = turnPiece(piece(), turn);
			expect(contents.pictures?.images).toEqual([SMALL]);
			expect(contents.pictures?.places).toEqual([
				{ image: 0, x: x - 0.75, y: y + 0.25 },
			]);
		},
	);

	it.each(TURNS)("%s and back gives the piece it began with", (turn) => {
		const times = turn === "left" || turn === "right" ? 4 : 2;
		let turned = piece();
		for (let i = 0; i < times; i++) turned = turnPiece(turned, turn);
		expect(turned).toEqual(piece());
	});
});

describe("the limit on pictures", () => {
	/** A piece of one track and one picture. */
	const pieceWith = (seed: number) => {
		const map = newMap();
		addStraight(map, 0, 0);
		map.addPicture(defined(LARGE[seed]), -0.5, 0.5);
		return copyArea(map, AREA, COPY);
	};
	const fullMap = () => {
		const map = newMap();
		for (let seed = 0; seed < 5; seed++) {
			map.addPicture(defined(LARGE[seed]), 9.5 + seed, 0.5);
		}
		addStraight(map, 0, 0);
		return map;
	};

	it("refuses a piece that goes over it, changing nothing and saying why", () => {
		const map = fullMap();
		const before = serializeMap(map);
		const piece = pieceWith(5);
		const entries = record(() => {
			expect(() => placePiece(map, piece, { x: 0, y: 0 })).toThrow(
				"The picture “large5” takes the railway over 10 MB",
			);
		});
		expect(entries).toEqual([]);
		expect(serializeMap(map)).toEqual(before);
	});

	it("takes a piece whose pictures the railway already has", () => {
		const map = fullMap();
		placePiece(map, pieceWith(4), { x: 0, y: 0 });
		expect(map.getPictures()).toHaveLength(6);
		expect(map.getPictureImages()).toHaveLength(5);
	});

	it("takes a piece that replaces as much as it brings", () => {
		const map = fullMap();
		placePiece(map, pieceWith(5), { x: 11, y: 0 });
		expect(map.getPictureImages().map(({ name }) => name)).toEqual([
			"large0",
			"large5",
		]);
	});

	it("never stops a move", () => {
		const map = fullMap();
		moveArea(map, areaBetween(10, 0, 14, 0), { x: 12, y: 3 });
		expect(pictures(map).map(([, x, y]) => [x, y])).toEqual(
			[11.5, 12.5, 13.5, 14.5, 15.5].map((x) => [x, 3.5]),
		);
	});
});
