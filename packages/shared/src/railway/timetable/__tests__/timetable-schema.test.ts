import { describe, expect, it } from "vitest";
import { isTimetableDocument } from "../timetable-schema";
import { twoServiceTimetable } from "./fixtures";

describe("isTimetableDocument", () => {
	it("knows a valid timetable", () => {
		expect(isTimetableDocument(twoServiceTimetable())).toBe(true);
	});

	it("knows a broken timetable by its list of services", () => {
		expect(isTimetableDocument({ version: 999, services: [null] })).toBe(true);
	});

	it.each([
		["a railway", { version: 1, tracks: [] }],
		["a railway that also lists services", { tracks: [], services: [] }],
		["an unrelated object", { name: "Ashfield" }],
		["a list", []],
		["null", null],
	])("does not take %s for one", (_, input) => {
		expect(isTimetableDocument(input)).toBe(false);
	});
});
