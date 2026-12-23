import {
	BufferType,
	CrossoverType,
	createTrackData,
	FlyoverType,
	Map as Map_,
	StraightType,
	SwitchType,
} from "@rail-op-sim/shared";
import { describe, expect, it } from "vitest";
import { CELL_SIZE } from "#/lib/grid";
import { strokes } from "#/renderer/__tests__/strokes";
import { heatmapColor } from "#/renderer/heatmap";
import { createHeatmapLayer } from "#/renderer/layers/HeatmapLayer";

const newMap = (): Map_ => {
	const map = new Map_();
	map.setImageSize(1);
	return map;
};

const colorsOf = (map: Map_): (number | undefined)[] => {
	const layer = createHeatmapLayer();
	layer.draw(map, "speed", false);
	const [, ...lines] = strokes(layer.container);
	return lines.map((s) => s.color);
};

const speed = (kmh: number) => heatmapColor("speed", kmh, false);

describe("HeatmapLayer", () => {
	it("gives each rail of a crossover its own colour, on one outline", () => {
		const map = newMap();
		const track = map.addTrack(
			createTrackData("crossover", CrossoverType.CROSSOVER1),
			0,
			0,
		);
		track.setTrackMainSpeed(40);
		track.setTrackSecondarySpeed(160);
		expect(colorsOf(map)).toEqual([speed(160), speed(40)]);
	});

	it("draws lengths, with the ends swapped", () => {
		const map = newMap();
		map
			.addTrack(createTrackData("switch", SwitchType.SWITCH1), 0, 0)
			.setTrackSecondaryLength(700);
		const layer = createHeatmapLayer();
		layer.draw(map, "length", true);
		const [outline, ...lines] = strokes(layer.container);
		expect(lines.map((s) => s.color)).toEqual([
			heatmapColor("length", 700, true),
			heatmapColor("length", 100, true),
		]);
		expect(outline?.width).toBeGreaterThan(lines.at(0)?.width ?? Infinity);
	});

	it("draws the rail on top of a flyover last, main or not", () => {
		const map = newMap();
		const track = map.addTrack(
			createTrackData("flyover", FlyoverType.FLYOVER2),
			0,
			0,
		);
		track.setTrackMainSpeed(40);
		track.setTrackSecondarySpeed(160);
		expect(colorsOf(map)).toEqual([speed(40), speed(160)]);
	});

	it("draws one line for a buffer, across the cell", () => {
		const map = newMap();
		map.addTrack(createTrackData("buffer", BufferType.BUFFERLEFT), 0, 0);
		const layer = createHeatmapLayer();
		layer.draw(map, "speed", false);
		const [outline, ...lines] = strokes(layer.container);
		expect(lines).toHaveLength(1);
		// why: pixi pads the bounds by half the stroke on every side.
		expect(layer.container.getLocalBounds().width).toBeCloseTo(
			CELL_SIZE + (outline?.width ?? 0),
		);
	});

	it("draws tracks of one value together, and nothing once cleared", () => {
		const map = newMap();
		for (const gx of [0, 1, 2]) {
			map.addTrack(createTrackData("straight", StraightType.STRAIGHTH), gx, 0);
		}
		expect(colorsOf(map)).toEqual([speed(200)]);

		const layer = createHeatmapLayer();
		layer.draw(map, "speed", false);
		layer.clear();
		expect(strokes(layer.container)).toEqual([]);
		layer.draw(newMap(), "speed", false);
		expect(strokes(layer.container)).toEqual([]);
	});
});
