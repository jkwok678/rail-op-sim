import { describe, expect, it, vi } from "vitest";
import { loadMap, unorderedMap } from "../../testing";
import {
	beginRecording,
	endRecording,
	redoEntries,
	undoEntries,
} from "../effect-journal";
import {
	BridgeUnderpassType,
	ExitType,
	LinkedType,
	ParapetType,
	Platform,
	SignalType,
	StraightType,
	SwitchType,
} from "../enums";
import { Map_ } from "../map";
import {
	areaBetween,
	copyArea,
	countPieces,
	deleteArea,
	moveArea,
	placePiece,
} from "../map/area";
import { setPreferredDirectionsAlongPath } from "../map/map-connectivity";
import { parseSerializedMap } from "../map/map-schema";
import { serializeMap } from "../map/map-serialization";
import { SignalAspect } from "../track/signal-aspects";
import { createTrackData } from "../track/track-factory";
import type { FontInfo } from "../types";
import { defined, trackAt } from "./test-helpers";

const FONT: FontInfo = { family: "Arial", pointSize: 12 };
const CUT = { names: true };
const COPY = { names: false };

function newMap(): Map_ {
	const map = new Map_();
	map.setImageSize(1);
	return map;
}

const straight = () => createTrackData("straight", StraightType.STRAIGHTH);

function addPlatforms(map: Map_, xs: number[], y: number): void {
	for (const x of xs) {
		map.addTrack(straight(), x, y);
		map.addPlatform(Platform.UP, x, y);
	}
}

function addStation(
	map: Map_,
	xs: number[],
	y: number,
	name: string,
	label = { x: defined(xs[0]), y: y + 2 },
): void {
	addPlatforms(map, xs, y);
	const text = map.createAddText(label.x, label.y, name, FONT);
	map.linkLocalText(defined(xs[0]), y, text);
}

const nameAt = (map: Map_, x: number, y: number) =>
	map.getNamedElementAt(x, y)?.getText()?.getReadableText() ?? null;
const labels = (map: Map_) =>
	map.getTextList().map((text) => text.getReadableText());

/** A line with directions from exit to exit through a station, a signal, points, a crossing and a siding name. */
function busyMap(): Map_ {
	const map = newMap();
	map.addTrack(createTrackData("exit", ExitType.EXITLEFT), 0, 0);
	addStation(map, [1, 2, 3, 4], 0, "Alton", { x: 2.375, y: 2.25 });
	map.createAddConcourse(2, 1);
	const signal = map.addTrack(
		createTrackData("signal", SignalType.SIGNALRIGHT),
		5,
		0,
	);
	signal.setAspect(SignalAspect.TWO_ASPECT);
	const points = map.addTrack(
		createTrackData("switch", SwitchType.SWITCHTIGHT1),
		6,
		0,
	);
	points.setTrackMainSpeed(80);
	points.setTrackMainLength(150);
	points.setTrackSecondarySpeed(40);
	points.setTrackSecondaryLength(60);
	map.addTrack(straight(), 7, 0);
	map.addLevelCrossing(7, 0);
	map.addTrack(straight(), 8, 0);
	map.createAddNamedLocation(8, 0);
	map.linkLocalText(8, 0, map.createAddText(8, -1, "Siding", FONT));
	map.addTrack(createTrackData("exit", ExitType.EXITRIGHT), 9, 0);
	setPreferredDirectionsAlongPath(map, trackAt(map, 0, 0), trackAt(map, 9, 0));
	map.createAddParapet(ParapetType.PARAPET3, 3, 1);
	map.createAddText(6.5, 1.25, "note", FONT);
	return map;
}

function portalMap(): Map_ {
	const map = newMap();
	map.addTrack(createTrackData("linked", LinkedType.LINKRIGHT), 0, 0);
	map.addTrack(createTrackData("linked", LinkedType.LINKLEFT), 3, 0);
	map.connectTwoLinkedTracks(0, 0);
	map.connectTwoLinkedTracks(3, 0);
	return map;
}

describe("copyArea", () => {
	it("measures the piece from the bottom left cell of the area", () => {
		const piece = copyArea(busyMap(), areaBetween(6, -1, 8, 1), CUT);
		expect([piece.width, piece.height]).toEqual([3, 3]);
		expect(piece.contents.tracks.map(({ x, y }) => [x, y]).sort()).toEqual([
			[0, 1],
			[1, 1],
			[2, 1],
		]);
		expect(
			piece.contents.texts.map((t) => [t.readableText, t.x, t.y]).sort(),
		).toEqual([
			["Siding", 2, 0],
			["note", 0.5, 2.25],
		]);
	});

	it("leaves the map alone, and shares nothing with it", () => {
		const map = busyMap();
		const before = serializeMap(map);
		const piece = copyArea(map, areaBetween(0, -1, 9, 3), CUT);
		const copied = structuredClone(piece);
		expect(serializeMap(map)).toEqual(before);

		for (const track of piece.contents.tracks) track.mainSpeed = 1;
		for (const text of piece.contents.texts) text.font.family = "Other";
		expect(serializeMap(map)).toEqual(before);

		const again = copyArea(map, areaBetween(0, -1, 9, 3), CUT);
		trackAt(map, 1, 0).setPlatform1(false);
		trackAt(map, 5, 0).setAspect(SignalAspect.FOUR_ASPECT);
		expect(again).toEqual(copied);
	});

	it.each([CUT, COPY])("passes the file schema as JSON, %o", (options) => {
		const { contents } = copyArea(busyMap(), areaBetween(2, 0, 7, 3), options);
		expect(parseSerializedMap(JSON.parse(JSON.stringify(contents)))).toEqual(
			contents,
		);
	});

	it("takes a station's label with it, wherever the label lies", () => {
		const map = newMap();
		addStation(map, [0, 1], 0, "Alton", { x: 9, y: 9 });
		const area = areaBetween(0, 0, 1, 0);
		expect(copyArea(map, area, CUT).contents.texts).toHaveLength(1);
		expect(copyArea(map, area, COPY).contents.texts).toEqual([]);
	});

	it.each([CUT, COPY])(
		"leaves out the label of a station outside the area, %o",
		(options) => {
			const map = newMap();
			addStation(map, [0, 1], 0, "Alton", { x: 9, y: 9 });
			map.createAddText(8, 9, "free", FONT);
			const { contents } = copyArea(map, areaBetween(8, 8, 10, 10), options);
			expect(contents.texts.map((t) => t.readableText)).toEqual(["free"]);
		},
	);
});

describe("moveArea", () => {
	it.each([
		["everything", areaBetween(0, -1, 9, 3)],
		["half the station", areaBetween(3, 0, 6, 1)],
		["the middle of the station", areaBetween(2, 0, 3, 0)],
		["the label without its station", areaBetween(2, 2, 3, 3)],
		["the siding under its name", areaBetween(8, 0, 8, 0)],
		["nothing", areaBetween(20, 20, 30, 30)],
	])("gives the same map when put back where it was: %s", (_, area) => {
		const map = busyMap();
		const before = unorderedMap(serializeMap(map));
		moveArea(map, area, { x: area.left, y: area.bottom });
		expect(unorderedMap(serializeMap(map))).toEqual(before);
	});

	it("keeps everything at the new place, but for directions at the open edges", () => {
		const map = busyMap();
		const area = areaBetween(1, -1, 8, 3);
		const original = copyArea(map, area, CUT);
		moveArea(map, area, { x: 21, y: 9 });

		const moved = copyArea(map, areaBetween(21, 9, 28, 13), CUT);
		const directions = (x: number) =>
			trackAt(map, x, 10).getPreferredDirections().length;
		expect([21, 22, 27, 28].map(directions)).toEqual([0, 1, 1, 0]);
		for (const track of original.contents.tracks) {
			if (track.x === 0 || track.x === 7) delete track.preferredDirections;
		}
		expect(unorderedMap(moved.contents)).toEqual(
			unorderedMap(original.contents),
		);
		expect(map.getTotalTrack()).toBe(10);
	});

	it("moves onto part of itself", () => {
		const map = busyMap();
		const area = areaBetween(1, 0, 8, 3);
		const original = copyArea(map, area, CUT);
		moveArea(map, area, { x: 3, y: 1 });
		const moved = copyArea(map, areaBetween(3, 1, 10, 4), CUT);
		for (const track of [
			...original.contents.tracks,
			...moved.contents.tracks,
		]) {
			delete track.preferredDirections;
		}
		expect(unorderedMap(moved.contents)).toEqual(
			unorderedMap(original.contents),
		);
		expect(map.getTotalTrack()).toBe(10);
	});

	it("takes the name with part of a station, and off the rest", () => {
		const map = newMap();
		addStation(map, [0, 1, 2, 3], 0, "Alton");
		moveArea(map, areaBetween(2, 0, 3, 0), { x: 10, y: 10 });
		expect([0, 1].map((x) => nameAt(map, x, 0))).toEqual([null, null]);
		expect([10, 11].map((x) => nameAt(map, x, 10))).toEqual(["Alton", "Alton"]);
		expect(labels(map)).toEqual(["Alton"]);
		expect(defined(map.getTextList()[0]).getLocationX()).toBe(8);
	});

	it("keeps one name for the station when the part moved still touches the rest", () => {
		const map = newMap();
		addStation(map, [0, 1, 2, 3], 0, "Alton");
		moveArea(map, areaBetween(2, 0, 3, 0), { x: 1, y: 1 });
		for (const [x, y] of [
			[0, 0],
			[1, 0],
			[1, 1],
			[2, 1],
		] as const) {
			expect(nameAt(map, x, y)).toBe("Alton");
		}
		expect(labels(map)).toEqual(["Alton"]);
	});

	it("leaves a free label that only reads the same as the name", () => {
		const map = newMap();
		addStation(map, [0], 0, "Alton");
		map.createAddText(5, 5, "Alton", FONT);
		moveArea(map, areaBetween(0, 0, 0, 0), { x: 10, y: 10 });
		expect(labels(map)).toEqual(["Alton", "Alton"]);
	});
});

describe("placePiece after a copy", () => {
	it("keeps all but the names and their labels", () => {
		const map = busyMap();
		const area = areaBetween(0, -1, 9, 3);
		const before = unorderedMap(serializeMap(map));
		const piece = copyArea(map, area, COPY);
		placePiece(map, piece, { x: 0, y: 20 });

		const placed = copyArea(map, areaBetween(0, 20, 9, 24), CUT).contents;
		expect(placed.texts.map((t) => t.readableText)).toEqual(["note"]);
		const expected = copyArea(busyMap(), area, CUT).contents;
		for (const element of [
			...expected.tracks,
			...expected.namedLocations,
			...expected.concourses,
		]) {
			delete element.textIndex;
		}
		expected.texts = expected.texts.filter((t) => t.readableText === "note");
		expect(unorderedMap(placed)).toEqual(unorderedMap(expected));

		deleteArea(map, areaBetween(0, 20, 9, 24));
		expect(unorderedMap(serializeMap(map))).toEqual(before);
	});

	it("can be placed twice", () => {
		const map = busyMap();
		const piece = copyArea(map, areaBetween(0, -1, 9, 3), COPY);
		placePiece(map, piece, { x: 0, y: 20 });
		placePiece(map, piece, { x: 0, y: 40 });
		expect(map.getTotalTrack()).toBe(30);
		trackAt(map, 1, 21).setPlatform1(false);
		expect(trackAt(map, 1, 41).hasPlatform()).toBe(true);
	});

	it("gives platforms placed beside a named station its name", () => {
		const map = newMap();
		addStation(map, [0, 1], 0, "Alton");
		addPlatforms(map, [20, 21, 22], 0);
		const piece = copyArea(map, areaBetween(20, 0, 22, 0), COPY);
		placePiece(map, piece, { x: 2, y: 0 });
		expect([2, 3, 4].map((x) => nameAt(map, x, 0))).toEqual([
			"Alton",
			"Alton",
			"Alton",
		]);
		expect(nameAt(map, 20, 0)).toBeNull();
	});

	it.each([
		[2, "right"],
		[-3, "left"],
	])(
		"gives named locations on track the name of the one beside them, placed at x %i, on its %s",
		(x) => {
			const map = newMap();
			for (const at of [0, 1, 20, 21, 22]) {
				map.addTrack(straight(), at, 0);
				map.createAddNamedLocation(at, 0);
			}
			const label = map.createAddText(0, 1, "Siding", FONT);
			map.getNamedLocationAt(0, 0)?.setText(label);
			map.getNamedLocationAt(1, 0)?.setText(label);
			const piece = copyArea(map, areaBetween(20, 0, 22, 0), COPY);
			placePiece(map, piece, { x, y: 0 });
			expect([x, x + 1, x + 2].map((at) => nameAt(map, at, 0))).toEqual([
				"Siding",
				"Siding",
				"Siding",
			]);
		},
	);

	it("gives all platforms placed between two stations one of the names", () => {
		const ask = vi.fn(() => "Barton");
		const map = new Map_({ textSelectionPrompt: ask });
		map.setImageSize(1);
		addStation(map, [0], 0, "Alton");
		addStation(map, [3], 0, "Barton");
		addPlatforms(map, [10, 11], 0);
		placePiece(map, copyArea(map, areaBetween(10, 0, 11, 0), COPY), {
			x: 1,
			y: 0,
		});
		expect(nameAt(map, 1, 0)).toBe("Alton");
		expect(nameAt(map, 2, 0)).toBe("Alton");
		expect(ask).not.toHaveBeenCalled();
	});

	it("does not name plain track or a bridge beside a station", () => {
		const map = newMap();
		addStation(map, [0], 0, "Alton");
		map.addTrack(straight(), 20, 0);
		map.addTrack(
			createTrackData("bridgeUnderpass", BridgeUnderpassType.BRIDGE1),
			20,
			1,
		);
		const piece = copyArea(map, areaBetween(20, 0, 20, 1), COPY);
		placePiece(map, piece, { x: 1, y: 0 });
		placePiece(map, piece, { x: -1, y: -1 });
		expect(nameAt(map, 1, 0)).toBeNull();
		expect(nameAt(map, -1, 0)).toBeNull();
	});

	it("is not done to a railway that is loaded", () => {
		const map = newMap();
		addPlatforms(map, [1], 0);
		addPlatforms(map, [0], 0);
		trackAt(map, 0, 0).setText(map.createAddText(0, 2, "Alton", FONT));
		expect(nameAt(loadMap(serializeMap(map)), 1, 0)).toBeNull();
	});
});

describe("portals", () => {
	it.each([CUT, COPY])("stay paired when both are in the area, %o", (names) => {
		const map = portalMap();
		const piece = copyArea(map, areaBetween(0, 0, 3, 0), names);
		placePiece(map, piece, { x: 10, y: 5 });
		expect(trackAt(map, 10, 5).getOtherLinkedTrack()).toBe(trackAt(map, 13, 5));
		expect(trackAt(map, 13, 5).getOtherLinkedTrack()).toBe(trackAt(map, 10, 5));
		expect(trackAt(map, 0, 0).getOtherLinkedTrack()).toBe(trackAt(map, 3, 0));
	});

	it.each([CUT, COPY])(
		"are unpaired when the partner is outside, %o",
		(names) => {
			const map = portalMap();
			const piece = copyArea(map, areaBetween(0, 0, 1, 0), names);
			placePiece(map, piece, { x: 10, y: 5 });
			expect(trackAt(map, 10, 5).isLinked()).toBe(false);
			expect(trackAt(map, 3, 0).getOtherLinkedTrack()).toBe(trackAt(map, 0, 0));
		},
	);
});

describe("placing over what is there", () => {
	const blankPiece = (width: number, height: number) =>
		copyArea(newMap(), areaBetween(0, 0, width - 1, height - 1), CUT);

	it("clears the empty cells of the piece too, and nothing around it", () => {
		const map = busyMap();
		placePiece(map, blankPiece(3, 1), { x: 5, y: 0 });
		expect([5, 6, 7].some((x) => map.hasTrackAt(x, 0))).toBe(false);
		expect(map.hasTrackAt(4, 0) && map.hasTrackAt(8, 0)).toBe(true);
	});

	it("over part of a station leaves the name on the rest", () => {
		const map = newMap();
		addStation(map, [0, 1, 2], 0, "Alton");
		addStation(map, [20], 0, "Barton");
		const piece = copyArea(map, areaBetween(20, 0, 20, 0), CUT);
		deleteArea(map, areaBetween(20, 0, 20, 0));
		placePiece(map, piece, { x: 1, y: 0 });
		expect([0, 1, 2].map((x) => nameAt(map, x, 0))).toEqual([
			"Alton",
			"Barton",
			"Alton",
		]);
		expect(labels(map).sort()).toEqual(["Alton", "Barton"]);
	});

	it("over a whole station takes its label", () => {
		const map = newMap();
		addStation(map, [0, 1], 0, "Alton", { x: 9, y: 9 });
		placePiece(map, blankPiece(2, 1), { x: 0, y: 0 });
		expect(labels(map)).toEqual([]);
	});

	it("over a portal unpairs the one it was paired with", () => {
		const map = portalMap();
		placePiece(map, blankPiece(1, 1), { x: 0, y: 0 });
		expect(trackAt(map, 3, 0).isLinked()).toBe(false);
	});

	it("takes a label that starts under it, and leaves one that only runs into it", () => {
		const map = newMap();
		map.createAddText(0, 0, "starts under", FONT);
		map.createAddText(-1, 1, "runs into", FONT);
		placePiece(map, blankPiece(3, 3), { x: 0, y: 0 });
		expect(labels(map)).toEqual(["runs into"]);
	});
});

it("undoes a cut and its placing exactly, and redoes it", () => {
	const map = busyMap();
	addStation(map, [20, 21], 5, "Barton");
	const before = serializeMap(map);
	beginRecording();
	moveArea(map, areaBetween(3, 0, 8, 3), { x: 20, y: 5 });
	const entries = endRecording();
	const after = serializeMap(map);
	expect(after).not.toEqual(before);
	undoEntries(map, entries);
	expect(serializeMap(map)).toEqual(before);
	redoEntries(map, entries);
	expect(serializeMap(map)).toEqual(after);
});

describe("countPieces", () => {
	it("counts each piece, and a label that is not a station's", () => {
		const map = busyMap();
		// why: ten pieces of track, a named location, a concourse, a parapet and the note.
		expect(countPieces(map, areaBetween(0, -1, 9, 3))).toBe(14);
		expect(countPieces(map, areaBetween(2, 2, 3, 3))).toBe(0);
		expect(countPieces(map, areaBetween(7, 1, 7, 1))).toBe(1);
	});

	it("leaves out the cells of the excepted area", () => {
		const map = busyMap();
		const area = areaBetween(1, 0, 4, 0);
		expect(countPieces(map, area, areaBetween(0, 0, 2, 0))).toBe(2);
		expect(countPieces(map, area, area)).toBe(0);
	});
});
