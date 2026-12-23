import {
	deserializeMap,
	Map as Map_,
	ParapetType,
	SERIALIZED_MAP_VERSION,
	type SerializedMap,
	StraightType,
	serializeMap,
} from "@rail-op-sim/shared";
import { describe, expect, it } from "vitest";
import {
	encodeMap,
	InvalidMapFileError,
	inferMapFileFormat,
	mapFileName,
	parseMapText,
} from "#/lib/mapFile";
import { pictureMap, pngImage } from "./pictures.fixture";

const sample: SerializedMap = {
	version: SERIALIZED_MAP_VERSION,
	imageSize: 1,
	tracks: [
		{
			data: {
				kind: "straight",
				subtype: StraightType.STRAIGHTH,
				platform1: true,
				platform2: false,
				levelCrossing: false,
			},
			x: 0,
			y: 0,
			mainSpeed: 80,
			mainLength: 40,
			secondarySpeed: -1,
			secondaryLength: -1,
			linkedTo: [1, 0],
			preferredDirections: [{ entry: 3, exit: 5 }],
			textIndex: 0,
		},
	],
	namedLocations: [{ x: 5, y: 0, textIndex: 0 }],
	concourses: [],
	parapets: [{ type: ParapetType.PARAPET1, x: 1, y: 2 }],
	texts: [
		{
			x: 5,
			y: 0,
			readableText: "Depot",
			font: { family: "JetBrains Mono", pointSize: 12 },
		},
	],
};

describe("inferMapFileFormat", () => {
	it("reads the extension, including the shorter .yml", () => {
		expect(inferMapFileFormat("railway.json")).toBe("json");
		expect(inferMapFileFormat("railway.YAML")).toBe("yaml");
		expect(inferMapFileFormat("map.yml")).toBe("yaml");
	});

	it("falls back to the first non-whitespace character when there is no extension", () => {
		expect(inferMapFileFormat("map", '{\n  "version": 1\n}')).toBe("json");
		expect(inferMapFileFormat("map", "version: 1\n")).toBe("yaml");
	});
});

describe("encodeMap / parseMapText", () => {
	it("round-trips JSON", async () => {
		const text = await encodeMap(sample, "json");
		expect(text).toContain('"version": 1');
		expect(await parseMapText(text, "json")).toEqual(sample);
	});

	it("round-trips YAML", async () => {
		const text = await encodeMap(sample, "yaml");
		expect(text).toMatch(/^version: 1\b/m);
		expect(text).toContain("readableText: Depot");
		expect(await parseMapText(text, "yaml")).toEqual(sample);
	});

	it("loads a JSON document saved as YAML (YAML 1.2 is a JSON superset)", async () => {
		const json = await encodeMap(sample, "json");
		expect(await parseMapText(json, "yaml")).toEqual(sample);
	});

	it("survives serialize → YAML → deserialize on a live map", async () => {
		const map = new Map_();
		map.addTrack(
			{
				kind: "straight",
				subtype: StraightType.STRAIGHTH,
				platform1: false,
				platform2: false,
				levelCrossing: false,
			},
			0,
			0,
		);
		const restored = new Map_();
		deserializeMap(
			await parseMapText(await encodeMap(serializeMap(map), "yaml"), "yaml"),
			restored,
		);
		expect(restored.getTotalTrack()).toBe(1);
		expect(restored.getTrackAt(0, 0)?.data.subtype).toBe(
			StraightType.STRAIGHTH,
		);
	});

	it.each(["json", "yaml"] as const)(
		"keeps the home view through %s, and adds none to a file without it",
		async (format) => {
			const home = { left: -3.25, bottom: -2, right: 8.125, top: 4.5 };
			const text = await encodeMap({ ...sample, home }, format);
			expect(await parseMapText(text, format)).toEqual({ ...sample, home });
			expect(await encodeMap(sample, format)).not.toContain("home");
		},
	);

	it("rejects malformed JSON and YAML", async () => {
		await expect(parseMapText("{", "json")).rejects.toThrow(
			InvalidMapFileError,
		);
		await expect(parseMapText("{", "json")).rejects.toThrow("not valid JSON");
		await expect(parseMapText("version: [", "yaml")).rejects.toThrow(
			InvalidMapFileError,
		);
		await expect(parseMapText("version: [", "yaml")).rejects.toThrow(
			"not valid YAML",
		);
	});

	it("rejects a well-formed document that is not a map", async () => {
		await expect(parseMapText("{}", "json")).rejects.toThrow(
			"Unsupported map version",
		);
		await expect(parseMapText("version: 1\n", "yaml")).rejects.toThrow(
			/not a valid map.*imageSize/,
		);
	});

	it("rejects a track whose subtype does not belong to its kind", async () => {
		const doc = serializeMap(new Map_());
		doc.tracks.push({
			data: {
				kind: "straight",
				subtype: StraightType.STRAIGHTH,
				platform1: false,
				platform2: false,
				levelCrossing: false,
			},
			x: 0,
			y: 0,
			mainSpeed: 1,
			mainLength: 1,
			secondarySpeed: -1,
			secondaryLength: -1,
		});
		const text = (await encodeMap(doc, "json")).replace("STRAIGHTH", "SWITCH1");
		await expect(parseMapText(text, "json")).rejects.toThrow(
			InvalidMapFileError,
		);
		await expect(parseMapText(text, "json")).rejects.toThrow(
			"tracks.0.data.subtype",
		);
	});
});

describe("mapFileName", () => {
	it("matches the encoding", () => {
		expect(mapFileName("json")).toBe("railway.json");
		expect(mapFileName("yaml")).toBe("railway.yaml");
	});
});

describe("pictures in a file", () => {
	it.each(["json", "yaml"] as const)(
		"round-trip through %s",
		async (format) => {
			const map = pictureMap(
				pngImage("a.png", 0, 300_000),
				pngImage("b.png", 1),
			);
			expect(await parseMapText(await encodeMap(map, format), format)).toEqual(
				map,
			);
		},
	);
});
