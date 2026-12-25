import type { SimView, TrainView } from "@rail-op-sim/shared";
import { Container, Graphics, Text, Ticker } from "pixi.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CELL_SIZE, gridToWorld } from "#/lib/grid";
import { DEFAULT_MIN_ZOOM, DEFAULT_ZOOM } from "#/lib/zoomConstants";
import {
	attachOperateLayers,
	type OperateLayersSource,
} from "#/renderer/operateLayers";
import { defined, simView, trainView } from "../../lib/__tests__/test-helpers";

const seg = (gx: number) => ({ gx, gy: 0, entry: 3, exit: 5, from: 0, to: 1 });

const train = (over: Partial<TrainView> = {}): TrainView =>
	trainView({ headcode: "1A01", segs: [seg(1), seg(2)], ...over });

const view = (over: Partial<SimView> = {}): SimView =>
	simView({
		time: 0,
		run: "running",
		speed: 1,
		signals: [
			{
				gx: 3,
				gy: 0,
				subtype: "SIGNALRIGHT",
				aspect: 2,
				aspects: 4,
				callingOn: false,
				failed: false,
			},
			{
				gx: 5,
				gy: 0,
				subtype: "SIGNALRIGHT",
				aspect: 0,
				aspects: 4,
				callingOn: false,
				failed: false,
			},
		],
		points: [{ gx: 4, gy: 0, subtype: "SWITCH3", a: 3, b: 5 }],
		levelCrossings: [
			{
				subtype: "STRAIGHTH",
				cells: [
					{ gx: 7, gy: 0 },
					{ gx: 7, gy: 1 },
				],
				barriers: "down",
				manual: false,
				forgotten: false,
			},
		],
		routes: [{ id: "R1", kind: "auto", segs: [seg(3), seg(4)] }],
		pendingRoute: { kind: "preferred", segs: [seg(6)] },
		trains: [train()],
		arrivals: [],
		upcoming: [],
		actionsDue: [],
		...over,
	});

function childOf<T>(
	parent: Container,
	index: number,
	ctor: abstract new (...args: never[]) => T,
): T {
	const child = defined(parent.children[index], `${ctor.name}[${index}]`);
	if (!(child instanceof ctor)) {
		throw new Error(`expected child ${index} to be ${ctor.name}`);
	}
	return child;
}

const layer = (world: Container, label: string): Container => {
	const child = world.children.find((c) => c.label === label);
	if (!(child instanceof Container)) {
		throw new Error(`expected layer ${label}`);
	}
	return child;
};

const drawn = (world: Container, label: string): boolean =>
	layer(world, label).children.some(
		(c) => c instanceof Graphics && c.visible && c.bounds.width > 0,
	);

const trainTexts = (world: Container, index: number): Text[] =>
	childOf(layer(world, "trains"), index, Container).children.map((c) => {
		if (!(c instanceof Text)) throw new Error("expected a Text");
		return c;
	});
const headcodes = (world: Container): string[] =>
	trainTexts(world, 1).map((text) => text.text);
const longRefs = (world: Container): string[] =>
	trainTexts(world, 2).map((text) => text.text);

function createTestSource(): {
	source: OperateLayersSource;
	setMode: (next: "railway" | "operate") => void;
	setView: (next: SimView | null) => void;
	setMarks: (next: { gx: number; gy: number }[]) => void;
	setLongRefs: (next: boolean) => void;
	setDark: (next: boolean) => void;
	reset: () => void;
} {
	let mode: "railway" | "operate" = "operate";
	let currentView: SimView | null = null;
	let marks: { gx: number; gy: number }[] = [];
	let longRefsOn = false;
	let dark = false;
	const darkListeners = new Set<() => void>();
	const longRefListeners = new Set<() => void>();
	const modeListeners = new Set<() => void>();
	const viewListeners = new Set<() => void>();
	const markListeners = new Set<() => void>();

	return {
		source: {
			isOperateMode: () => mode === "operate",
			getView: () => currentView,
			subscribeMode: (onChange) => {
				modeListeners.add(onChange);
				return () => modeListeners.delete(onChange);
			},
			subscribeView: (onChange) => {
				viewListeners.add(onChange);
				return () => viewListeners.delete(onChange);
			},
			longServiceRefsShown: () => longRefsOn,
			subscribeLongServiceRefs: (onChange) => {
				longRefListeners.add(onChange);
				return () => longRefListeners.delete(onChange);
			},
			getRouteMarks: () => marks,
			subscribeRouteMarks: (onChange) => {
				markListeners.add(onChange);
				return () => markListeners.delete(onChange);
			},
			isDark: () => dark,
			subscribeDark: (onChange) => {
				darkListeners.add(onChange);
				return () => darkListeners.delete(onChange);
			},
		},
		setMode(next) {
			if (next === mode) return;
			mode = next;
			for (const listener of modeListeners) listener();
		},
		setLongRefs(next) {
			longRefsOn = next;
			for (const listener of longRefListeners) listener();
		},
		setDark(next) {
			dark = next;
			for (const listener of darkListeners) listener();
		},
		setMarks(next) {
			marks = next;
			for (const listener of markListeners) listener();
		},
		setView(next) {
			if (next === currentView) return;
			currentView = next;
			for (const listener of viewListeners) listener();
		},
		reset() {
			mode = "operate";
			currentView = null;
			marks = [];
			longRefsOn = false;
			dark = false;
		},
	};
}

const testSource = createTestSource();
let world: Container;
let ticker: Ticker;
let frameAt = 0;
const frame = (ms: number): void => {
	frameAt += ms;
	ticker.update(frameAt);
};
let detach: () => void;
const setOverrides = vi.fn();
const overrides = (): ReadonlyMap<string, readonly string[]> =>
	setOverrides.mock.lastCall?.[0] ?? new Map();
const setLevelCrossingArt = vi.fn();
const crossings = (): ReadonlyMap<string, string | null> =>
	setLevelCrossingArt.mock.lastCall?.[0] ?? new Map();
const lowered = new Map([
	["7,0", "levelCrossingVTop.svg"],
	["7,1", "levelCrossingVBottom.svg"],
]);

beforeEach(() => {
	vi.useFakeTimers();
	testSource.reset();
	setOverrides.mockClear();
	setLevelCrossingArt.mockClear();
	world = new Container();
	ticker = new Ticker();
	frameAt = 0;
	frame(1);
	detach = attachOperateLayers(
		world,
		{ setOverrides },
		{ setLevelCrossingArt },
		ticker,
		testSource.source,
	);
});

afterEach(() => {
	detach();
	vi.useRealTimers();
	testSource.setMode("railway");
});

describe("attachOperateLayers", () => {
	it("draws routes and trains from the view", () => {
		testSource.setView(view());
		expect(drawn(world, "routes")).toBe(true);
		expect(drawn(world, "trains")).toBe(true);
		expect(headcodes(world)).toEqual(["1A01"]);
	});

	it("shows signal aspects and point lies in the track's art", () => {
		testSource.setView(view());
		expect(overrides()).toEqual(
			new Map([
				["3,0", ["signalRightDoubleYellow.svg"]],
				["5,0", ["signalRight.svg"]],
				["4,0", ["switchGapped3.svg", "switchStraight3.svg"]],
			]),
		);
	});

	it("gives the track its usual art back outside operate mode", () => {
		testSource.setView(view());
		testSource.setMode("railway");
		expect(overrides().size).toBe(0);
		expect(crossings().size).toBe(0);
	});

	it("shows a crossing's lowered barriers", () => {
		testSource.setView(view());
		expect(crossings()).toEqual(lowered);
	});

	it("shows the manual art for a crossing lowered by hand", () => {
		testSource.setView(
			view({
				levelCrossings: [
					{
						...defined(view().levelCrossings[0], "levelCrossings[0]"),
						manual: true,
					},
				],
			}),
		);
		expect(crossings()).toEqual(
			new Map([
				["7,0", "levelCrossingVTopManual.svg"],
				["7,1", "levelCrossingVBottomManual.svg"],
			]),
		);
	});

	it("flashes a crossing whose barriers are on the move", () => {
		const moving = view({
			pendingRoute: null,
			levelCrossings: [
				{
					...defined(view().levelCrossings[0], "levelCrossings[0]"),
					barriers: "lowering",
				},
			],
		});
		testSource.setView(moving);
		const first = crossings().size;
		vi.advanceTimersByTime(250);
		expect(crossings().size).not.toBe(first);
	});

	describe("with a hand-lowered crossing nobody uses", () => {
		const steady = new Map([
			["7,0", "levelCrossingVTopManual.svg"],
			["7,1", "levelCrossingVBottomManual.svg"],
		]);
		const forgotten = view({
			pendingRoute: null,
			levelCrossings: [
				{
					...defined(view().levelCrossings[0], "levelCrossings[0]"),
					manual: true,
					forgotten: true,
				},
			],
		});
		/** What is drawn at each of the next four flashes. */
		const flashes = () =>
			Array.from({ length: 4 }, () => {
				vi.advanceTimersByTime(250);
				return crossings();
			});
		const blinkedOff = new Map([
			["7,0", null],
			["7,1", null],
		]);

		it("keeps it steady at the usual zoom", () => {
			testSource.setView(forgotten);
			expect(flashes()).toEqual([steady, steady, steady, steady]);
		});

		it("blinks it when zoomed out, and puts it back after zooming in", () => {
			testSource.setView(forgotten);
			world.scale.set(DEFAULT_MIN_ZOOM);
			expect(flashes()).toEqual([blinkedOff, steady, blinkedOff, steady]);
			vi.advanceTimersByTime(250);
			expect(crossings()).toEqual(blinkedOff);
			world.scale.set(DEFAULT_ZOOM);
			expect(flashes()).toEqual([steady, steady, steady, steady]);
		});
	});

	it("puts a train's headcode on the middle of its body", () => {
		testSource.setView(view());
		const text = childOf(
			childOf(layer(world, "trains"), 1, Container),
			0,
			Text,
		);
		// Segs at gx 1 and 2 run left to right: the body spans gx 1's entry
		// edge to gx 2's exit edge, so its middle is the edge between them.
		const middle = gridToWorld(1, 0).x + CELL_SIZE / 2;
		expect(text.position.x).toBeCloseTo(middle);
		expect(text.position.y).toBeCloseTo(gridToWorld(1, 0).y);
		expect(text.rotation).toBeCloseTo(0);
	});

	describe("long service references", () => {
		const long = (over: Partial<TrainView> = {}) =>
			view({ trains: [train({ longServiceRef: "5-1A01", ...over })] });

		it("are not made while the setting is off", () => {
			testSource.setView(long());
			expect(longRefs(world)).toEqual([]);
			expect(headcodes(world)).toEqual(["1A01"]);
		});

		it("come and go with the setting, with no update from the session", () => {
			testSource.setView(long());
			testSource.setLongRefs(true);
			expect(longRefs(world)).toEqual(["5-1A01"]);
			expect(headcodes(world)).toEqual(["1A01"]);
			testSource.setLongRefs(false);
			expect(longRefs(world)).toEqual([]);
			expect(headcodes(world)).toEqual(["1A01"]);
		});

		it("are drawn from the start when the setting was already on", () => {
			detach();
			world = new Container();
			testSource.setLongRefs(true);
			detach = attachOperateLayers(
				world,
				{ setOverrides },
				{ setLevelCrossingArt },
				ticker,
				testSource.source,
			);
			testSource.setView(long());
			expect(longRefs(world)).toEqual(["5-1A01"]);
		});

		it("say nothing for a short reference, or once a train takes one", () => {
			testSource.setLongRefs(true);
			testSource.setView(view());
			expect(longRefs(world)).toEqual([]);
			testSource.setView(long());
			expect(longRefs(world)).toEqual(["5-1A01"]);
			testSource.setView(long({ longServiceRef: "7-2B01" }));
			expect(longRefs(world)).toEqual(["7-2B01"]);
			testSource.setView(view());
			expect(longRefs(world)).toEqual([]);
			expect(headcodes(world)).toEqual(["1A01"]);
		});

		it("go with the train, and with operate mode", () => {
			testSource.setLongRefs(true);
			testSource.setView(long());
			testSource.setMode("railway");
			expect(longRefs(world)).toEqual([]);
			testSource.setMode("operate");
			expect(longRefs(world)).toEqual(["5-1A01"]);
			testSource.setView(view({ trains: [] }));
			expect(longRefs(world)).toEqual([]);
		});

		const up = (gy: number) => ({
			gx: 1,
			gy,
			entry: 7,
			exit: 1,
			from: 0,
			to: 1,
		});
		const down = (gy: number) => ({ ...up(gy), entry: 1, exit: 7 });
		const left = (gx: number) => ({ ...seg(gx), entry: 5, exit: 3 });

		it.each([
			["right", [seg(1), seg(2)]],
			["left", [left(2), left(1)]],
			["up", [up(1), up(2)]],
			["down", [down(2), down(1)]],
		])("sit level above a train pointing %s", (_way, segs) => {
			testSource.setLongRefs(true);
			testSource.setView(long({ segs }));
			const text = defined(trainTexts(world, 2)[0], "long reference");
			const body = childOf(layer(world, "trains"), 0, Graphics).bounds;
			expect(text.rotation).toBe(0);
			expect(text.anchor.y).toBe(1);
			expect(text.position.y).toBeLessThanOrEqual(body.minY + 1e-6);
			expect(text.position.y).toBeGreaterThan(body.minY - CELL_SIZE / 2);
			expect(text.position.x).toBeGreaterThanOrEqual(body.minX - 1e-6);
			expect(text.position.x).toBeLessThan(body.maxX);
		});
	});

	it("slides a train between updates, and stops drawing once it is there", () => {
		const first = view();
		testSource.setView(first);
		const [bodies, labels] = [
			childOf(layer(world, "trains"), 0, Graphics),
			childOf(layer(world, "trains"), 1, Container),
		];
		const x = () => childOf(labels, 0, Text).position.x;
		const start = x();
		testSource.setView({
			...first,
			time: 0.1,
			trains: [train({ segs: [seg(2), seg(3)] })],
		});
		expect(x()).toBe(start);
		frame(50);
		expect(x()).toBeCloseTo(start + CELL_SIZE / 2);
		frame(50);
		expect(x()).toBeCloseTo(start + CELL_SIZE);
		const draw = vi.spyOn(bodies, "clear");
		frame(16);
		expect(draw).not.toHaveBeenCalled();
	});

	it("leaves the ticker when the canvas closes", () => {
		const before = ticker.count;
		detach();
		expect(ticker.count).toBe(before - 1);
	});

	it("drops a train's label once it has gone", () => {
		testSource.setView(view());
		testSource.setView(view({ trains: [] }));
		expect(headcodes(world)).toEqual([]);
	});

	it("skips a train with nothing on the railway yet", () => {
		testSource.setView(view({ trains: [train({ segs: [] })] }));
		expect(headcodes(world)).toEqual([]);
	});

	it("flashes a route that is still setting", () => {
		testSource.setView(view({ routes: [] }));
		const shown = drawn(world, "routes");
		vi.advanceTimersByTime(250);
		expect(drawn(world, "routes")).not.toBe(shown);
	});

	it("rings a half-made route's start and via points until they are cleared", () => {
		const rings = () => childOf(layer(world, "routes"), 3, Graphics);
		testSource.setView(view({ routes: [], pendingRoute: null }));
		expect(rings().bounds.width).toBe(0);
		testSource.setMarks([
			{ gx: 1, gy: 0 },
			{ gx: 4, gy: 0 },
		]);
		expect(rings().bounds.width).toBeGreaterThan(0);
		testSource.setMarks([]);
		expect(rings().bounds.width).toBe(0);
	});

	describe("failed points", () => {
		const failed = (over: Partial<SimView> = {}) =>
			view({
				pendingRoute: null,
				levelCrossings: [],
				failures: [{ gx: 4, gy: 0, kind: "points", repair: "unknown" }],
				...over,
			});
		const outline = () => childOf(layer(world, "failures"), 0, Graphics);
		const solid = () => childOf(layer(world, "failures"), 1, Graphics);
		/** What shows at each of the next four flashes. */
		const flashes = () =>
			Array.from({ length: 4 }, () => {
				vi.advanceTimersByTime(250);
				return [outline().visible, solid().visible];
			});

		it("have a steady square over their cell, until repaired", () => {
			testSource.setView(failed());
			const { minX, maxX, minY, maxY } = outline().bounds;
			const { x, y } = gridToWorld(4, 0);
			expect((minX + maxX) / 2).toBeCloseTo(x);
			expect((minY + maxY) / 2).toBeCloseTo(y);
			expect(maxX - minX).toBeCloseTo(CELL_SIZE);
			expect(flashes()).toEqual(Array(4).fill([true, false]));
			testSource.setView(failed({ failures: [] }));
			expect(drawn(world, "failures")).toBe(false);
		});

		it("flash a solid square when zoomed out, and are steady after zooming in", () => {
			testSource.setView(failed());
			world.scale.set(DEFAULT_MIN_ZOOM);
			expect(flashes()).toEqual([
				[false, false],
				[false, true],
				[false, false],
				[false, true],
			]);
			world.scale.set(DEFAULT_ZOOM);
			expect(flashes()).toEqual(Array(4).fill([true, false]));
		});

		it("are black on a light map and white on a dark one", () => {
			const container = layer(world, "failures");
			expect(container.tint).toBe(0x000000);
			testSource.setDark(true);
			expect(container.tint).toBe(0xffffff);
		});

		it("are not shown outside operate mode", () => {
			testSource.setView(failed());
			testSource.setMode("railway");
			expect(drawn(world, "failures")).toBe(false);
		});
	});

	describe("locked track", () => {
		const locks = (): SimView["lockedRoutes"] => [
			{ id: "R9", segs: [seg(8), seg(9)], releaseAt: 120 },
		];
		const lockLayer = () => childOf(layer(world, "routes"), 2, Graphics);
		const setRoutes = () => childOf(layer(world, "routes"), 0, Graphics);

		it("is drawn apart from set and pending routes, and goes when released", () => {
			testSource.setView(view({ routes: [], pendingRoute: null }));
			expect(lockLayer().bounds.width).toBe(0);
			testSource.setView(
				view({ routes: [], pendingRoute: null, lockedRoutes: locks() }),
			);
			expect(lockLayer().bounds.width).toBeGreaterThan(0);
			expect(setRoutes().bounds.width).toBe(0);
			testSource.setView(view({ routes: [], pendingRoute: null }));
			expect(lockLayer().bounds.width).toBe(0);
		});

		it("covers the cells it holds with crosses as well as a band", () => {
			testSource.setView(
				view({ routes: [], pendingRoute: null, lockedRoutes: locks() }),
			);
			const { x, width, height } = lockLayer().bounds;
			// why: the band alone is `CELL_SIZE * 0.3` thick, so anything taller is the crosses.
			expect(height).toBeGreaterThan(CELL_SIZE * 0.3);
			const first = gridToWorld(8, 0).x;
			const last = gridToWorld(9, 0).x;
			expect(x).toBeLessThanOrEqual(first);
			expect(x + width).toBeGreaterThanOrEqual(last);
		});

		it("does not flash with the pending route", () => {
			testSource.setView(view({ lockedRoutes: locks() }));
			vi.advanceTimersByTime(250);
			expect(lockLayer().visible).toBe(true);
			expect(lockLayer().bounds.width).toBeGreaterThan(0);
		});

		it("is redrawn only when the locks change", () => {
			const first = view({ lockedRoutes: locks() });
			testSource.setView(first);
			const drawings = vi.spyOn(lockLayer(), "clear");
			testSource.setView({ ...first, time: 1 });
			expect(drawings).not.toHaveBeenCalled();
			testSource.setView({ ...first, lockedRoutes: [] });
			expect(drawings).toHaveBeenCalledTimes(1);
		});

		it("is not drawn outside operate mode", () => {
			testSource.setView(view({ lockedRoutes: locks() }));
			testSource.setMode("railway");
			expect(lockLayer().bounds.width).toBe(0);
		});
	});

	it("draws nothing outside operate mode", () => {
		testSource.setView(view());
		testSource.setMode("railway");
		expect(drawn(world, "routes")).toBe(false);
		expect(drawn(world, "trains")).toBe(false);
	});

	describe("drawing only what changed", () => {
		const routePart = (index: number) =>
			childOf(layer(world, "routes"), index, Graphics);
		/** why: a Graphics is cleared before each drawing, so this counts drawings. */
		const drawings = (g: Graphics) => vi.spyOn(g, "clear");

		it("moves a train without redrawing routes, signals or crossings", () => {
			const first = view();
			testSource.setView(first);
			const setRoutes = drawings(routePart(0));
			const pending = drawings(routePart(1));
			const marks = drawings(routePart(3));
			const bodies = drawings(childOf(layer(world, "trains"), 0, Graphics));
			setOverrides.mockClear();
			setLevelCrossingArt.mockClear();
			testSource.setView({
				...first,
				time: 0.1,
				trains: [train({ segs: [seg(2), seg(3)] })],
			});
			frame(100);
			expect(bodies).toHaveBeenCalledTimes(1);
			for (const part of [setRoutes, pending, marks]) {
				expect(part).not.toHaveBeenCalled();
			}
			expect(setOverrides).not.toHaveBeenCalled();
			expect(setLevelCrossingArt).not.toHaveBeenCalled();
		});

		it("redraws each part when its own section changes", () => {
			const first = view();
			testSource.setView(first);
			const setRoutes = drawings(routePart(0));
			const pending = drawings(routePart(1));
			setOverrides.mockClear();
			setLevelCrossingArt.mockClear();

			testSource.setView({ ...first, routes: [] });
			expect(setRoutes).toHaveBeenCalledTimes(1);
			expect(pending).not.toHaveBeenCalled();

			testSource.setView({ ...first, routes: [], pendingRoute: null });
			expect(setRoutes).toHaveBeenCalledTimes(2);
			expect(pending).toHaveBeenCalledTimes(1);
			expect(setOverrides).not.toHaveBeenCalled();
			expect(setLevelCrossingArt).not.toHaveBeenCalled();

			const third = { ...first, signals: [], levelCrossings: [] };
			testSource.setView(third);
			expect(overrides().size).toBe(1);
			expect(crossings().size).toBe(0);
			testSource.setView({ ...third, points: [] });
			expect(overrides().size).toBe(0);
		});

		it("flashes a route by hiding it, not by drawing it again", () => {
			testSource.setView(view());
			const pending = drawings(routePart(1));
			const setRoutes = drawings(routePart(0));
			vi.advanceTimersByTime(250);
			expect(routePart(1).visible).toBe(false);
			expect(routePart(0).visible).toBe(true);
			vi.advanceTimersByTime(250);
			expect(routePart(1).visible).toBe(true);
			expect(pending).not.toHaveBeenCalled();
			expect(setRoutes).not.toHaveBeenCalled();
		});

		it("draws everything again on return to operate mode", () => {
			testSource.setView(
				view({
					lockedRoutes: [{ id: "R9", segs: [seg(8), seg(9)], releaseAt: 120 }],
				}),
			);
			testSource.setMarks([{ gx: 1, gy: 0 }]);
			testSource.setMode("railway");
			expect(routePart(2).bounds.width).toBe(0);
			expect(routePart(3).bounds.width).toBe(0);
			testSource.setMode("operate");
			for (const index of [0, 1, 2, 3]) {
				expect(routePart(index).bounds.width).toBeGreaterThan(0);
			}
			expect(overrides().size).toBe(3);
			expect(crossings()).toEqual(lowered);
		});
	});
});
