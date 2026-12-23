import { describe, expect, it } from "vitest";
import { StraightType } from "../enums";
import { Map_ } from "../map";
import { InvalidMapError, parseSerializedMap } from "../map/map-schema";
import { serializeMap } from "../map/map-serialization";
import { createTrackData } from "../track/track-factory";

function savedMap() {
	const map = new Map_();
	map.addTrack(createTrackData("straight", StraightType.STRAIGHTH), 0, 0);
	return serializeMap(map);
}

describe("parseSerializedMap", () => {
	it("returns a saved map unchanged", () => {
		const saved = savedMap();
		expect(parseSerializedMap(saved)).toEqual(saved);
	});

	it.each([
		["null", null],
		["text", "railway"],
		["a list", []],
	])("refuses %s", (_, input) => {
		expect(() => parseSerializedMap(input)).toThrow(InvalidMapError);
		expect(() => parseSerializedMap(input)).toThrow(/not an object/);
	});

	it.each([
		["another version", { version: 999 }, "Unsupported map version: 999"],
		["no version", {}, "Unsupported map version: undefined"],
	])("refuses a file with %s", (_, input, message) => {
		expect(() => parseSerializedMap(input)).toThrow(InvalidMapError);
		expect(() => parseSerializedMap(input)).toThrow(message);
	});

	it("names the one field that is wrong", () => {
		const read = () => parseSerializedMap({ ...savedMap(), imageSize: "16" });
		expect(read).toThrow(InvalidMapError);
		expect(read).toThrow(/^File is not a valid map\. imageSize: /);
		expect(read).not.toThrow(/more/);
	});

	const home = { left: -3.25, bottom: -2, right: 8, top: 4.5 };

	it("accepts a home view", () => {
		const saved = { ...savedMap(), home };
		expect(parseSerializedMap(saved)).toEqual(saved);
	});

	it.each([
		["a missing edge", { left: 0, bottom: 0, right: 1 }],
		["an edge that is not a number", { ...home, top: "4" }],
		["an infinite edge", { ...home, right: Number.POSITIVE_INFINITY }],
		["no width", { ...home, right: home.left }],
		["its top below its bottom", { ...home, top: -3 }],
		["nothing in it", null],
	])("refuses a home view with %s", (_, bad) => {
		const read = () => parseSerializedMap({ ...savedMap(), home: bad });
		expect(read).toThrow(InvalidMapError);
		expect(read).toThrow(/home/);
	});

	it("lists the first problems and counts the rest", () => {
		const tracks = Array.from({ length: 20 }, () => null);
		expect(() => parseSerializedMap({ ...savedMap(), tracks })).toThrow(
			/tracks\.0: .*; …and \d+ more$/,
		);
	});
});
