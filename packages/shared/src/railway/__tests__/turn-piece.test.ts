import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { passingLoop } from "../../sim/__tests__/fixtures";
import { builtMapArb, loadMap, numRuns, serializedMapArb } from "../../testing";
import {
	CrossoverType,
	CurvedType,
	ExitType,
	LinkedType,
	ParapetType,
	Platform,
	SignalType,
	StraightType,
} from "../enums";
import { Map_ } from "../map";
import {
	areaBetween,
	copyArea,
	type MapPiece,
	moveArea,
	turnPiece,
	turnPoint,
} from "../map/area";
import {
	getConnectivityReport,
	setPreferredDirectionsAlongPath,
} from "../map/map-connectivity";
import { type SerializedMap, serializeMap } from "../map/map-serialization";
import { TURNS, type Turn } from "../track/pieceTurns";
import { SignalAspect } from "../track/signal-aspects";
import { createTrackData } from "../track/track-factory";
import type { FontInfo } from "../types";
import { defined, trackAt } from "./test-helpers";

const FONT: FontInfo = { family: "Arial", pointSize: 12 };
const NAMES = { names: true };

/** The turns that together give the piece back. */
const CYCLES: [string, Turn[]][] = [
	["mirror twice", ["mirror", "mirror"]],
	["flip twice", ["flip", "flip"]],
	["half twice", ["half", "half"]],
	["right four times", ["right", "right", "right", "right"]],
	["left four times", ["left", "left", "left", "left"]],
	["right then left", ["right", "left"]],
	["mirror, flip, half", ["mirror", "flip", "half"]],
];

function newMap(): Map_ {
	const map = new Map_();
	map.setImageSize(1);
	return map;
}

const wholePiece = (contents: SerializedMap): MapPiece => ({
	width: 8,
	height: 5,
	contents,
});

const turnAll = (piece: MapPiece, turns: readonly Turn[]) =>
	turns.reduce(turnPiece, piece);

/** Mirrored, "/" becomes "\", so what was the main rail is the secondary one. */
function smallPiece(): MapPiece {
	const map = newMap();
	map.addTrack(createTrackData("straight", StraightType.STRAIGHTH), 0, 0);
	map.addPlatform(Platform.UP, 0, 0);
	map.linkLocalText(0, 0, map.createAddText(0, 1, "Alton", FONT));
	const signal = map.addTrack(
		createTrackData("signal", SignalType.SIGNALRIGHT),
		1,
		0,
	);
	signal.setAspect(SignalAspect.SHUNT);
	map.createAddConcourse(0, 1);
	map.createAddParapet(ParapetType.PARAPET1, 2, 1);
	map.createAddNamedLocation(3, 1);
	return copyArea(map, areaBetween(0, 0, 3, 1), NAMES);
}

describe("turnPoint", () => {
	it.each<[Turn, [number, number]]>([
		["mirror", [2, 0]],
		["flip", [0, 1]],
		["right", [0, 2]],
		["left", [1, 0]],
		["half", [2, 1]],
	])(
		"takes the bottom left corner of a 3 by 2 piece, by %s, to %j",
		(turn, [x, y]) => {
			const size = { width: 3, height: 2 };
			expect(turnPoint({ x: 0, y: 0 }, size, turn)).toEqual({ x, y });
		},
	);
});

describe("turnPiece", () => {
	it("turns every kind of piece with its place", () => {
		const { width, height, contents } = turnPiece(smallPiece(), "right");
		expect([width, height]).toEqual([2, 4]);
		expect(
			contents.tracks.map(({ x, y, data }) => ({ x, y, ...data })),
		).toEqual([
			expect.objectContaining({
				x: 0,
				y: 3,
				subtype: StraightType.STRAIGHTV,
				platform1: false,
				platform2: true,
			}),
			expect.objectContaining({
				x: 0,
				y: 2,
				subtype: SignalType.SIGNALDOWN,
				aspect: SignalAspect.SHUNT,
			}),
		]);
		expect(contents.concourses).toEqual([{ x: 1, y: 3, textIndex: 0 }]);
		expect(contents.namedLocations).toEqual([{ x: 1, y: 0 }]);
		expect(contents.parapets).toEqual([
			{ type: ParapetType.PARAPET11, x: 1, y: 1 },
		]);
		expect(defined(contents.tracks[0]).textIndex).toBe(0);
	});

	it("leaves the piece it is given alone", () => {
		const piece = smallPiece();
		const before = structuredClone(piece);
		for (const turn of TURNS) turnPiece(piece, turn);
		expect(piece).toEqual(before);
	});

	it("moves a label left by its width in a mirror, and turns it about its middle", () => {
		const map = newMap();
		// why: four letters of 8 points are one cell wide, half the font height for each.
		map.createAddText(1, 2, "note", { family: "Arial", pointSize: 8 });
		const piece = copyArea(map, areaBetween(0, 0, 5, 3), NAMES);
		const placeAfter = (turn: Turn) => {
			const { x, y } = defined(turnPiece(piece, turn).contents.texts[0]);
			return [x, y];
		};
		expect(TURNS.map((turn) => [turn, placeAfter(turn)])).toEqual([
			["mirror", [3, 2]],
			["flip", [1, 1]],
			["right", [1.5, 3.5]],
			["left", [0.5, 1.5]],
			["half", [3, 1]],
		]);
	});

	it("keeps speeds and lengths on their rails", () => {
		const map = newMap();
		const crossover = map.addTrack(
			createTrackData("crossover", CrossoverType.CROSSOVER1),
			0,
			0,
		);
		crossover.setTrackMainSpeed(80);
		crossover.setTrackMainLength(150);
		crossover.setTrackSecondarySpeed(40);
		crossover.setTrackSecondaryLength(60);
		const piece = copyArea(map, areaBetween(0, 0, 0, 0), NAMES);
		const figures = (turn: Turn) => {
			const track = defined(turnPiece(piece, turn).contents.tracks[0]);
			return [
				track.mainSpeed,
				track.mainLength,
				track.secondarySpeed,
				track.secondaryLength,
			];
		};
		// why: both rails of this one map to each other in a quarter turn, and each to itself in a half turn.
		expect(figures("right")).toEqual([40, 60, 80, 150]);
		expect(figures("half")).toEqual([80, 150, 40, 60]);
	});

	it.each(CYCLES)("gives a built railway back after %s", (_, turns) => {
		fc.assert(
			fc.property(builtMapArb, (saved) => {
				const piece = wholePiece(saved);
				expect(turnAll(piece, turns)).toEqual(piece);
			}),
			{ numRuns: numRuns() },
		);
	});

	it.each(CYCLES)("gives any turned railway back after %s", (_, turns) => {
		fc.assert(
			fc.property(serializedMapArb, (candidate) => {
				const saved = serializeMap(loadMap(candidate));
				// why: a file can hold a platform on the wrong side of points, which the first turn drops.
				const piece = turnPiece(wholePiece(saved), "mirror");
				expect(turnAll(piece, turns)).toEqual(piece);
			}),
			{ numRuns: numRuns() },
		);
	});

	it.each(TURNS)(
		"joins the same track and keeps all directions, %s",
		(turn) => {
			const joins = (contents: SerializedMap) => {
				const map = loadMap(contents);
				const report = getConnectivityReport(map);
				let directions = 0;
				map.forEachTrack((track) => {
					directions += track.getPreferredDirections().length;
				});
				return {
					directions,
					dangling: report.dangling.length,
					unpaired: report.unpairedLinked.length,
					undirected: report.undirected.length,
					broken: report.brokenRoutes.length,
				};
			};
			fc.assert(
				fc.property(serializedMapArb, (candidate) => {
					const saved = serializeMap(loadMap(candidate));
					const turned = turnPiece(wholePiece(saved), turn).contents;
					expect(joins(turned)).toEqual(joins(saved));
				}),
				{ numRuns: numRuns() },
			);
		},
	);

	it.each(TURNS)("keeps a loop of track connected, %s", (turn) => {
		const loop = newMap();
		for (const [subtype, x, y] of [
			[CurvedType.TIGHTCURVE1, 0, 2],
			[CurvedType.TIGHTCURVE2, 2, 2],
			[CurvedType.TIGHTCURVE3, 0, 0],
			[CurvedType.TIGHTCURVE4, 2, 0],
		] as const) {
			loop.addTrack(createTrackData("curved", subtype), x, y);
		}
		for (const at of [0, 2]) {
			loop.addTrack(createTrackData("straight", StraightType.STRAIGHTH), 1, at);
			loop.addTrack(createTrackData("straight", StraightType.STRAIGHTV), at, 1);
		}
		for (const map of [loop, passingLoop()]) {
			expect(getConnectivityReport(map).dangling).toEqual([]);
			const turned = turnPiece(wholePiece(serializeMap(map)), turn);
			const report = getConnectivityReport(loadMap(turned.contents));
			expect(report.dangling).toEqual([]);
			expect(report.total).toBe(map.getTotalTrack());
		}
	});

	it.each(TURNS)("keeps portals paired both ways, %s", (turn) => {
		const map = newMap();
		map.addTrack(createTrackData("linked", LinkedType.LINKRIGHT), 0, 0);
		map.addTrack(createTrackData("linked", LinkedType.LINKLEFT), 3, 1);
		map.connectTwoLinkedTracks(0, 0);
		map.connectTwoLinkedTracks(3, 1);
		const piece = copyArea(map, areaBetween(0, 0, 3, 1), NAMES);
		const turned = turnPiece(piece, turn);
		const [first, second] = [
			turnPoint({ x: 0, y: 0 }, piece, turn),
			turnPoint({ x: 3, y: 1 }, piece, turn),
		].map(({ x, y }) => trackAt(loadMap(turned.contents), x, y));
		const partner = defined(defined(first).getOtherLinkedTrack());
		expect(partner.data).toEqual(defined(second).data);
		expect(partner.getOtherLinkedTrack()).toBe(first);
	});
});

describe("moveArea with a turned piece", () => {
	it("keeps the directions at the edges where the track still joins", () => {
		const map = newMap();
		map.addTrack(createTrackData("exit", ExitType.EXITLEFT), 0, 0);
		for (let x = 1; x < 8; x++) {
			map.addTrack(createTrackData("straight", StraightType.STRAIGHTH), x, 0);
		}
		map.addTrack(createTrackData("exit", ExitType.EXITRIGHT), 8, 0);
		setPreferredDirectionsAlongPath(
			map,
			trackAt(map, 0, 0),
			trackAt(map, 8, 0),
		);
		const directions = () => {
			const counts: number[] = [];
			map.forEachTrack((track) => {
				counts.push(track.getPreferredDirections().length);
			});
			return counts;
		};
		const before = directions();
		expect(before).toEqual(Array(9).fill(1));

		const area = areaBetween(3, -1, 5, 1);
		const turnInPlace = (turn: Turn) =>
			moveArea(
				map,
				area,
				{ x: 3, y: -1 },
				turnPiece(copyArea(map, area, NAMES), turn),
			);
		turnInPlace("flip");
		expect(directions()).toEqual(before);
		// why: the track then runs up the area, so only the open edges lose theirs.
		turnInPlace("right");
		expect(directions().sort()).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 1]);
	});
});
