import { Map as Map_, Text, type Timetable } from "@rail-op-sim/shared";
import { describe, expect, it, vi } from "vitest";
import { convertRailosFiles, RailosImportError } from "#/lib/railosImport";

const broken: Timetable = {
	version: 1,
	startTime: 0,
	services: [
		{
			ref: "1A01",
			actions: [{ kind: "changeMaxSpeed", time: 0, maxSpeedKmh: Number.NaN }],
		},
	],
};

const brokenMap = new Map_();
brokenMap.addText(
	new Text(0, 0, "bad", { family: "sans-serif", pointSize: Number.NaN }),
);

vi.mock("@rail-op-sim/shared", async (importActual) => ({
	...(await importActual<typeof import("@rail-op-sim/shared")>()),
	convertRailosRailway: vi.fn(() => ({
		map: brokenMap,
		warnings: [],
		counts: { trackElements: 0, otherElements: 0, labels: 1 },
	})),
	convertRailosTimetable: vi.fn(() => ({ timetable: broken, warnings: [] })),
}));

describe("convertRailosFiles schema gate", () => {
	it("refuses converter output the timetable loader would refuse, naming the file", () => {
		const ttb = { name: "bad.ttb", bytes: new Uint8Array() };
		expect(() => convertRailosFiles([ttb])).toThrow(RailosImportError);
		expect(() => convertRailosFiles([ttb])).toThrow(/^bad\.ttb: /);
	});

	it("refuses converter output the map loader would refuse, naming the file", () => {
		const rly = { name: "bad.rly", bytes: new Uint8Array() };
		expect(() => convertRailosFiles([rly])).toThrow(RailosImportError);
		expect(() => convertRailosFiles([rly])).toThrow(/^bad\.rly: /);
	});
});
