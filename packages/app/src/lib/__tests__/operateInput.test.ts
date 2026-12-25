import { describe, expect, it } from "vitest";
import {
	type OperateInputState,
	resolveOperateClick,
} from "#/lib/operateInput";

const at = { gx: 3, gy: 1 };
const start = { gx: 1, gy: 1 };
const idle: OperateInputState = {
	routeKind: "preferred",
	cancelArmed: false,
	routeStart: null,
	routeVia: [],
};

describe("resolveOperateClick", () => {
	it.each([
		[
			"left, idle",
			idle,
			"left",
			false,
			{ type: "startRoute", at, kind: "preferred" },
		],
		["left on points, idle", idle, "left", true, { type: "togglePoints", at }],
		[
			"left on a signal with a route started",
			{ ...idle, routeStart: start },
			"left",
			false,
			{ type: "finishRoute", from: start, to: at, via: [], kind: "preferred" },
		],
		[
			"left on points with a route started",
			{ ...idle, routeStart: start },
			"left",
			true,
			{ type: "addVia", at },
		],
		[
			"left on the start again",
			{ ...idle, routeStart: at },
			"left",
			false,
			{ type: "abandonRoute" },
		],
		[
			"right with a route started",
			{ ...idle, routeStart: start },
			"right",
			false,
			{ type: "abandonRoute" },
		],
		["right, idle", idle, "right", false, { type: "none" }],
		[
			"right with cancel armed",
			{ ...idle, cancelArmed: true },
			"right",
			false,
			{ type: "cancelRoute", at },
		],
		[
			"left with cancel armed",
			{ ...idle, cancelArmed: true },
			"left",
			false,
			{ type: "cancelRoute", at },
		],
	] as const)("%s", (_, state, button, onPoints, expected) => {
		expect(
			resolveOperateClick(state, {
				button,
				cell: at,
				onPoints,
				onTrack: true,
				endsRoute: !onPoints,
			}),
		).toEqual(expected);
	});

	describe("a click on a level crossing", () => {
		const onCrossing = (state: OperateInputState, button: "left" | "right") =>
			resolveOperateClick(state, {
				button,
				cell: at,
				onPoints: false,
				onTrack: true,
				endsRoute: false,
				onCrossing: true,
			});

		it("lowers or raises it when nothing else is being asked", () => {
			expect(onCrossing(idle, "left")).toEqual({ type: "toggleCrossing", at });
		});

		it.each([
			["a route being started", { ...idle, routeStart: start }, "addVia"],
			["calling on", { ...idle, callOnArmed: true }, "callOn"],
			["cancelling", { ...idle, cancelArmed: true }, "cancelRoute"],
		] as const)("leaves the click to %s", (_, state, type) => {
			expect(onCrossing(state, "left").type).toBe(type);
		});

		it("leaves a click of either button to cancelling", () => {
			for (const button of ["left", "right"] as const) {
				expect(onCrossing({ ...idle, cancelArmed: true }, button)).toEqual({
					type: "cancelRoute",
					at,
				});
			}
			expect(onCrossing(idle, "right")).toEqual({ type: "none" });
		});
	});

	it("opens the train menu on idle right-click over a train, but respects cancel/routeStart first", () => {
		expect(
			resolveOperateClick(idle, {
				button: "right",
				cell: at,
				onPoints: false,
				onTrack: true,
				endsRoute: false,
				trainId: 7,
				screenX: 100,
				screenY: 200,
			}),
		).toEqual({
			type: "openTrainMenu",
			trainId: 7,
			screenX: 100,
			screenY: 200,
		});
		expect(
			resolveOperateClick(
				{ ...idle, cancelArmed: true },
				{
					button: "right",
					cell: at,
					onPoints: false,
					onTrack: true,
					endsRoute: false,
					trainId: 7,
				},
			),
		).toEqual({ type: "cancelRoute", at });
		expect(
			resolveOperateClick(
				{ ...idle, routeStart: start },
				{
					button: "right",
					cell: at,
					onPoints: false,
					onTrack: true,
					endsRoute: false,
					trainId: 7,
				},
			),
		).toEqual({ type: "abandonRoute" });
	});

	describe("with a route started", () => {
		const via1 = { gx: 4, gy: 2 };
		const via2 = { gx: 5, gy: 2 };
		const started = { ...idle, routeStart: start, routeVia: [via1] };
		const left = (cell: { gx: number; gy: number }, endsRoute = false) =>
			resolveOperateClick(started, {
				button: "left",
				cell,
				onPoints: false,
				onTrack: true,
				endsRoute,
			});

		it("pins plain track as the next via point", () => {
			expect(left(via2)).toEqual({ type: "addVia", at: via2 });
		});

		it("ends at a signal, buffers or exit through the via points", () => {
			expect(left(at, true)).toEqual({
				type: "finishRoute",
				from: start,
				to: at,
				via: [via1],
				kind: "preferred",
			});
		});

		it("ends on the last via point when it is clicked again", () => {
			expect(left(via1)).toEqual({
				type: "finishRoute",
				from: start,
				to: via1,
				via: [],
				kind: "preferred",
			});
		});

		it("ignores an earlier via point and empty ground", () => {
			const twice = { ...started, routeVia: [via1, via2] };
			expect(
				resolveOperateClick(twice, {
					button: "left",
					cell: via1,
					onPoints: false,
					onTrack: true,
					endsRoute: false,
				}),
			).toEqual({ type: "none" });
			expect(
				resolveOperateClick(started, {
					button: "left",
					cell: { gx: 9, gy: 9 },
					onPoints: false,
					onTrack: false,
					endsRoute: false,
				}),
			).toEqual({ type: "none" });
		});
	});
});
