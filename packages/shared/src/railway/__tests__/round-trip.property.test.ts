import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildGraph } from "../../sim/graph";
import {
	builtMapArb,
	loadMap,
	numRuns,
	serializedMapArb,
	timetableArb,
} from "../../testing";
import { parseSerializedMap } from "../map/map-schema";
import { serializeMap } from "../map/map-serialization";
import { parseTimetable } from "../timetable/timetable-schema";

const runs = numRuns(100);

describe("railway save and load", () => {
	it("loads a saved railway with nothing lost", () => {
		fc.assert(
			fc.property(builtMapArb, (saved) => {
				expect(serializeMap(loadMap(saved))).toEqual(saved);
			}),
			{ numRuns: runs },
		);
	});

	it("settles any loaded railway after one load", () => {
		fc.assert(
			fc.property(serializedMapArb, (candidate) => {
				const saved = serializeMap(loadMap(candidate));
				const reloaded = loadMap(saved);
				expect(serializeMap(reloaded)).toEqual(saved);
			}),
			{ numRuns: runs },
		);
	});

	it("gives the engine the same track graph after a reload", () => {
		fc.assert(
			fc.property(serializedMapArb, (candidate) => {
				const map = loadMap(candidate);
				const reloaded = loadMap(serializeMap(map));
				expect(buildGraph(reloaded)).toEqual(buildGraph(map));
			}),
			{ numRuns: runs },
		);
	});

	it("passes its own saved document through the file schema unchanged", () => {
		fc.assert(
			fc.property(serializedMapArb, (candidate) => {
				const saved = serializeMap(loadMap(candidate));
				const text = JSON.stringify(saved);
				expect(parseSerializedMap(JSON.parse(text))).toEqual(saved);
			}),
			{ numRuns: runs },
		);
	});
});

describe("timetable save and load", () => {
	it("passes any timetable through text and the schema unchanged", () => {
		fc.assert(
			fc.property(timetableArb, (timetable) => {
				const text = JSON.stringify(timetable);
				expect(parseTimetable(JSON.parse(text))).toEqual(timetable);
			}),
			{ numRuns: runs },
		);
	});
});
