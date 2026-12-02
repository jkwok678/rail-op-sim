import { describe, expect, it } from "vitest";
import { SignalType, StraightType, SwitchType } from "../enums";
import { getRails, signalFacingExit } from "../track/track-data";

describe("getRails", () => {
	it("gives a straight a single main rail", () => {
		expect(getRails("straight", "STRAIGHTH")).toEqual([
			{ a: 3, b: 5, secondary: false },
		]);
	});

	it("gives a dead end no rails", () => {
		expect(getRails("buffer", "BUFFERLEFT")).toEqual([]);
	});

	it("makes the straight-through rail of a switch the main one", () => {
		const rails = getRails("switch", "SWITCH1");
		expect(rails).toHaveLength(2);
		expect(rails.find((r) => !r.secondary)).toMatchObject({ a: 3, b: 5 });
		expect(rails.find((r) => r.secondary)).toMatchObject({ a: 2, b: 3 });
	});

	it("never pairs the branches of a split switch", () => {
		const rails = getRails("switch", "SWITCHSPLIT1");
		expect(rails.map((r) => [r.a, r.b])).toEqual([
			[2, 3],
			[3, 8],
		]);
		expect(rails.filter((r) => r.secondary)).toHaveLength(1);
	});

	it("gives every switch exactly one main and one secondary rail", () => {
		for (const subtype of Object.values(SwitchType)) {
			const rails = getRails("switch", subtype);
			expect(rails, subtype).toHaveLength(2);
			expect(
				rails.filter((r) => r.secondary),
				subtype,
			).toHaveLength(1);
		}
	});

	it("keeps the two paths of a crossover independent", () => {
		const rails = getRails("crossover", "CROSSOVER1");
		expect(rails.map((r) => [r.a, r.b, r.secondary])).toEqual([
			[1, 7, false],
			[3, 5, true],
		]);
	});
});

describe("signalFacingExit", () => {
	it.each([
		[SignalType.SIGNALLEFT, 3],
		[SignalType.SIGNALRIGHT, 5],
		[SignalType.SIGNALUP, 1],
		[SignalType.SIGNALDOWN, 7],
		[SignalType.SIGNALLEFTUP, 0],
		[SignalType.SIGNALRIGHTDOWN, 8],
		[SignalType.SIGNALRIGHTUP, 2],
		[SignalType.SIGNALLEFTDOWN, 6],
	] satisfies [SignalType, number][])(
		"protects travel for %s toward exit %s",
		(subtype, exit) => {
			expect(signalFacingExit(subtype)).toBe(exit);
		},
	);

	it("returns null for a non-signal", () => {
		expect(signalFacingExit(StraightType.STRAIGHTH)).toBeNull();
	});
});
