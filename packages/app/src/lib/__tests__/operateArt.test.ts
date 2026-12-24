import {
	type BarrierState,
	getRails,
	SignalAspect,
	SwitchType,
} from "@rail-op-sim/shared";
import { describe, expect, it } from "vitest";
import { art } from "#/assets/art";
import { SHUNT_SVG_MAP } from "#/lib/svgMap";
import {
	crossingArt,
	openCrossingTile,
	operateArt,
	pointsArt,
	signalArt,
} from "../operateArt";
import { simView } from "./test-helpers";

describe("signalArt", () => {
	it("lights a four-aspect signal for each aspect", () => {
		const art = (aspect: number) =>
			signalArt("SIGNALRIGHT", aspect, SignalAspect.FOUR_ASPECT);
		expect(art(0)).toEqual(["signalRight.svg"]);
		expect(art(1)).toEqual(["signalRightYellow.svg"]);
		expect(art(2)).toEqual(["signalRightDoubleYellow.svg"]);
		expect(art(3)).toEqual(["signalRightGreen.svg"]);
	});

	it("shows no double yellow on a three-aspect signal, no yellow on a two", () => {
		expect(signalArt("SIGNALUP", 2, SignalAspect.THREE_ASPECT)).toEqual([
			"signalUpGreen.svg",
		]);
		expect(signalArt("SIGNALUP", 1, SignalAspect.TWO_ASPECT)).toEqual([
			"signalUpGreen.svg",
		]);
	});

	it("shows two reds or two whites on a shunt signal", () => {
		expect(signalArt("SIGNALLEFTDOWN", 0, SignalAspect.SHUNT)).toEqual([
			"shuntLeftDownRed.svg",
		]);
		expect(signalArt("SIGNALLEFTDOWN", 3, SignalAspect.SHUNT)).toEqual([
			"shuntLeftDownWhite.svg",
		]);
	});

	it("shows a failed signal the same whatever else it shows", () => {
		for (const aspect of [0, 3]) {
			for (const callingOn of [false, true]) {
				expect(
					signalArt(
						"SIGNALUP",
						aspect,
						SignalAspect.FOUR_ASPECT,
						callingOn,
						true,
					),
				).toEqual(["signalUpFailed.svg"]);
				expect(
					signalArt("SIGNALUP", aspect, SignalAspect.SHUNT, callingOn, true),
				).toEqual(["shuntUpFailed.svg"]);
			}
		}
	});

	it("ignores what is not a signal", () => {
		expect(signalArt("STRAIGHTH", 3, SignalAspect.FOUR_ASPECT)).toBeNull();
	});
});

describe("pointsArt", () => {
	it("draws the gapped points and the rail they lie for", () => {
		// SWITCH3 runs W–E straight, diverging W–SE.
		expect(pointsArt("SWITCH3", 3, 5)).toEqual([
			"switchGapped3.svg",
			"switchStraight3.svg",
		]);
		expect(pointsArt("SWITCH3", 8, 3)).toEqual([
			"switchGapped3.svg",
			"switchDiverging3.svg",
		]);
	});

	it("names a split's legs as forks", () => {
		// SWITCHSPLIT1 leads from the west to NE (left) and SE (right).
		expect(pointsArt("SWITCHSPLIT1", 2, 3)).toEqual([
			"switchSplitGapped1.svg",
			"switchSplitLeftFork1.svg",
		]);
		expect(pointsArt("SWITCHSPLIT1", 3, 8)).toEqual([
			"switchSplitGapped1.svg",
			"switchSplitRightFork1.svg",
		]);
	});

	it("gives a switch's two rails different legs", () => {
		for (const subtype of Object.values(SwitchType)) {
			const legs = getRails("switch", subtype).map(
				(r) => pointsArt(subtype, r.a, r.b)?.[1],
			);
			expect(legs, subtype).toHaveLength(2);
			expect(legs[0], subtype).toBeTruthy();
			expect(legs[0], subtype).not.toBe(legs[1]);
		}
	});

	it("ignores a rail the points do not have", () => {
		expect(pointsArt("SWITCH3", 0, 8)).toBeNull();
	});
});

describe("operateArt", () => {
	it("keys each signal and set of points by cell", () => {
		const art = operateArt(
			simView({
				signals: [
					{
						gx: 1,
						gy: 2,
						subtype: "SIGNALLEFT",
						aspect: 3,
						aspects: 4,
						callingOn: false,
						failed: false,
					},
					{
						gx: 4,
						gy: 2,
						subtype: "SIGNALLEFT",
						aspect: 0,
						aspects: 4,
						callingOn: false,
						failed: true,
					},
				],
				points: [{ gx: -1, gy: 0, subtype: "SWITCH3", a: 3, b: 5 }],
			}),
		);
		expect(art).toEqual(
			new Map([
				["1,2", ["signalLeftGreen.svg"]],
				["4,2", ["signalLeftFailed.svg"]],
				["-1,0", ["switchGapped3.svg", "switchStraight3.svg"]],
			]),
		);
	});

	it("is empty with no view", () => {
		expect(operateArt(null).size).toBe(0);
	});
});

describe("openCrossingTile", () => {
	it("turns the barriers along a single track", () => {
		expect(openCrossingTile("STRAIGHTH", 0, 1)).toBe("levelCrossingV.svg");
		expect(openCrossingTile("STRAIGHTV", 0, 1)).toBe("levelCrossingH.svg");
	});

	it("puts barriers on the outer sides of a crossing over several tracks", () => {
		const across = (subtype: string) =>
			[0, 1, 2].map((i) => openCrossingTile(subtype, i, 3));
		expect(across("STRAIGHTH")).toEqual([
			"levelCrossingVTop.svg",
			"levelCrossingPlain.svg",
			"levelCrossingVBottom.svg",
		]);
		expect(across("STRAIGHTV")).toEqual([
			"levelCrossingHLeft.svg",
			"levelCrossingPlain.svg",
			"levelCrossingHRight.svg",
		]);
	});

	it("has manual art for each tile", () => {
		expect(openCrossingTile("STRAIGHTH", 0, 1, true)).toBe(
			"levelCrossingVManual.svg",
		);
		expect(
			[0, 1, 2].map((i) => openCrossingTile("STRAIGHTV", i, 3, true)),
		).toEqual([
			"levelCrossingHLeftManual.svg",
			"levelCrossingPlainManual.svg",
			"levelCrossingHRightManual.svg",
		]);
	});

	it("has nothing for a diagonal crossing", () => {
		expect(openCrossingTile("STRAIGHTLEFTUP", 0, 1)).toBeNull();
	});
});

describe("crossingArt", () => {
	const view = (barriers: BarrierState, manual = false, forgotten = false) =>
		simView({
			levelCrossings: [
				{
					subtype: "STRAIGHTV",
					cells: [{ gx: 4, gy: 5 }],
					barriers,
					manual,
					forgotten,
				},
			],
		});

	it("shows lowered barriers, and keeps the usual art while they are up", () => {
		expect(crossingArt(view("down"), false, false)).toEqual(
			new Map([["4,5", "levelCrossingH.svg"]]),
		);
		expect(crossingArt(view("up"), true, false).size).toBe(0);
	});

	it("shows the manual art for a crossing lowered by hand, while it lowers and once down", () => {
		expect(crossingArt(view("down", true), false, false)).toEqual(
			new Map([["4,5", "levelCrossingHManual.svg"]]),
		);
		expect(crossingArt(view("lowering", true), true, false)).toEqual(
			new Map([["4,5", "levelCrossingHManual.svg"]]),
		);
	});

	it("draws a raising crossing in the usual art even if it was lowered by hand", () => {
		expect(crossingArt(view("raising", true), true, false)).toEqual(
			new Map([["4,5", "levelCrossingH.svg"]]),
		);
	});

	it("alternates while the barriers move", () => {
		const movingStates: readonly BarrierState[] = ["lowering", "raising"];
		for (const moving of movingStates) {
			expect(crossingArt(view(moving), true, false).size).toBe(1);
			expect(crossingArt(view(moving), false, false).size).toBe(0);
		}
	});

	it("blinks a forgotten crossing off, but only zoomed out", () => {
		const steady = new Map([["4,5", "levelCrossingHManual.svg"]]);
		const left = view("down", true, true);
		expect(crossingArt(left, true, true)).toEqual(steady);
		expect(crossingArt(left, false, true)).toEqual(new Map([["4,5", null]]));
		expect(crossingArt(left, false, false)).toEqual(steady);
	});

	it("keeps one in use steady when zoomed out", () => {
		expect(crossingArt(view("down", true), false, true)).toEqual(
			new Map([["4,5", "levelCrossingHManual.svg"]]),
		);
	});
});

/** Every file operate mode can ask for. */
function operateArtFiles(): Set<string> {
	const signals = Object.keys(SHUNT_SVG_MAP).flatMap((subtype) =>
		[1, 2, 3, 4].flatMap((capability) =>
			[0, 1, 2, 3].flatMap((aspect) =>
				[
					[false, false],
					[true, false],
					[false, true],
				].flatMap(
					([callingOn, failed]) =>
						signalArt(subtype, aspect, capability, callingOn, failed) ?? [],
				),
			),
		),
	);
	const points = Object.values(SwitchType).flatMap((subtype) =>
		getRails("switch", subtype).flatMap(
			(r) => pointsArt(subtype, r.a, r.b) ?? [],
		),
	);
	const crossings = ["STRAIGHTH", "STRAIGHTV"].flatMap((subtype) =>
		[1, 3].flatMap((count) =>
			[false, true].flatMap((manual) =>
				Array.from(
					{ length: count },
					(_, i) => openCrossingTile(subtype, i, count, manual) ?? [],
				).flat(),
			),
		),
	);
	return new Set([...signals, ...points, ...crossings]);
}

describe("operate art", () => {
	it("is all bundled", () => {
		const missing = [...operateArtFiles()].filter((file) => !art.has(file));
		expect(missing).toEqual([]);
	});

	it("covers every signal state and points leg", () => {
		// 8 directions × (red, yellow, double yellow, green, calling-on, failed, shunt
		// red, shunt white, shunt failed) + 32 points × (gapped, two legs) + crossings lowered
		// over one track or several (2 × only, first, last; one plain), each also
		// in its manual form.
		expect(operateArtFiles().size).toBe(8 * 9 + 32 * 3 + 2 * (2 * 3 + 1));
	});
});
