import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
	areaBetween,
	copyArea,
	deserializeMap,
	isInArea,
	Map as Map_,
	type MapArea,
	moveArea,
	parseSerializedMap,
	type SerializedMap,
	serializeMap,
	type Turn,
	turnPiece,
} from "@rail-op-sim/shared";
import { unorderedMap } from "@rail-op-sim/shared/testing";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { defined } from "./test-helpers";

const railway = parseSerializedMap(
	parse(
		readFileSync(
			fileURLToPath(
				new URL(
					"../../../../../test-data/Lea Valley.railway.yaml",
					import.meta.url,
				),
			),
			"utf8",
		),
	),
);

const AND_BACK: [Turn, Turn][] = [
	["mirror", "mirror"],
	["flip", "flip"],
	["right", "left"],
	["left", "right"],
	["half", "half"],
];

const SIZE = 24;

function loaded(): Map_ {
	const map = new Map_();
	deserializeMap(railway, map);
	return map;
}

/** Six squares of track from all over the railway. */
function squares(): MapArea[] {
	const areas = new Map<string, MapArea>();
	for (const { x, y } of railway.tracks) {
		const [left, bottom] = [x, y].map((n) => Math.floor(n / SIZE) * SIZE);
		if (left === undefined || bottom === undefined) continue;
		areas.set(
			`${left},${bottom}`,
			areaBetween(left, bottom, left + SIZE - 1, bottom + SIZE - 1),
		);
	}
	const all = [...areas.values()];
	const step = Math.ceil(all.length / 6);
	return all.filter((_, index) => index % step === 0);
}

function turnInPlace(map: Map_, area: MapArea, turn: Turn): void {
	const piece = turnPiece(copyArea(map, area, { names: true }), turn);
	moveArea(map, area, { x: area.left, y: area.bottom }, piece);
}

/** Turned and turned back on the map, as one saved railway before and one after. */
function thereAndBack(area: MapArea, turn: Turn, back: Turn) {
	const map = loaded();
	const before = serializeMap(map);
	turnInPlace(map, area, turn);
	const between = serializeMap(map);
	turnInPlace(map, area, back);
	return { before, between, after: serializeMap(map) };
}

const byCell = ({ tracks }: SerializedMap) =>
	new Map(tracks.map((track) => [`${track.x},${track.y}`, track]));

/** Two cells deep: a direction dropped at the edge can take the one that leads to it. */
const isNearEdge = (
	{ left, bottom, right, top }: MapArea,
	x: number,
	y: number,
) =>
	isInArea(areaBetween(left - 2, bottom - 2, right + 2, top + 2), x, y) &&
	!isInArea(areaBetween(left + 2, bottom + 2, right - 2, top - 2), x, y);

it.each(AND_BACK)(
	"gives any area back as a piece, %s then %s",
	(turn, back) => {
		for (const area of squares()) {
			const piece = copyArea(loaded(), area, { names: true });
			expect(piece.contents.tracks.length).toBeGreaterThan(0);
			expect(turnPiece(turnPiece(piece, turn), back)).toEqual(piece);
		}
	},
);

it.each(AND_BACK)("gives the whole railway back, %s then %s", (turn, back) => {
	const everything = areaBetween(-5, -90, 124, 39);
	const { before, between, after } = thereAndBack(everything, turn, back);
	expect(unorderedMap(between)).not.toEqual(unorderedMap(before));
	expect(unorderedMap(after)).toEqual(unorderedMap(before));
});

it.each(AND_BACK)(
	"gives part of the railway back but for directions at its edges, %s then %s",
	(turn, back) => {
		for (const area of squares()) {
			const { before, after } = thereAndBack(area, turn, back);
			const now = byCell(after);
			expect(now.size).toBe(before.tracks.length);
			for (const track of before.tracks) {
				const { x, y, data } = track;
				const same = defined(now.get(`${x},${y}`));
				const figures = ({ mainSpeed, mainLength }: typeof track) => [
					mainSpeed,
					mainLength,
				];
				expect(same.data).toEqual(data);
				expect(figures(same)).toEqual(figures(track));
				// why: a portal cut from its partner has nowhere to lead either.
				if (data.kind === "linked" || isNearEdge(area, x, y)) continue;
				expect(same.preferredDirections).toEqual(track.preferredDirections);
			}
		}
	},
);
