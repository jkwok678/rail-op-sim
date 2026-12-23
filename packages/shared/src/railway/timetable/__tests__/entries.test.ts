import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { timetableArb } from "../../../testing/arbitraries";
import { entriesOf, withEntries } from "../entries";
import { parseTimetable } from "../timetable-schema";
import type { Timetable } from "../types";

const timetable = (above: unknown[]) => ({
	version: 1,
	startTime: 0,
	services: ["1A01", "2B01"].map((ref) => ({ ref, actions: [] })),
	comments: above.map((place, i) => ({ text: `c${i}`, above: place })),
});

const shown = (from: Timetable) =>
	entriesOf(from).map((e) => (e.kind === "service" ? e.service.ref : e.text));

describe("the list of entries", () => {
	it("puts each comment after the services above it, in stored order", () => {
		const parsed = parseTimetable(timetable([0, 0, 1, 2]));
		expect(shown(parsed)).toEqual(["c0", "c1", "1A01", "c2", "2B01", "c3"]);
		expect(entriesOf(parsed).map((e) => e.at)).toEqual([0, 1, 0, 2, 1, 3]);
	});

	it("turns back into the same timetable", () => {
		fc.assert(
			fc.property(timetableArb, (from) => {
				expect(withEntries(from, entriesOf(from))).toEqual(from);
			}),
		);
	});

	it("leaves the field out with no comments", () => {
		const { comments: _, ...plain } = timetable([]);
		expect(parseTimetable(plain)).toEqual(plain);
		expect(parseTimetable(timetable([]))).toEqual(plain);
	});

	it("opens a hand-edited file with odd places", () => {
		const odd = timetable([
			99,
			1.5,
			-3,
			"two",
			undefined,
			Number.POSITIVE_INFINITY,
		]);
		const parsed = parseTimetable(odd);
		expect(shown(parsed)).toEqual([
			"c2",
			"1A01",
			"2B01",
			"c1",
			"c0",
			"c3",
			"c4",
			"c5",
		]);
		expect(parsed.comments?.map((c) => c.above)).toEqual([0, 2, 2, 2, 2, 2]);
	});
});
