import {
	deserializeMap,
	getConnectivityReport,
	Map as RailMap,
	validateTimetable,
} from "@rail-op-sim/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	applyOperateIntent,
	changeSpeed,
	runOrPause,
	toggleRouteCancel,
	toggleSummary,
} from "#/lib/operateActions";
import { passLesson } from "#/lib/passLesson";
import { NO_TRAINS_PASSED, PASS_STEPS, passCard } from "#/lib/passTutorial";
import { PASSING_LOOP, SCENARIOS } from "#/scenarios";
import { useOperateStore } from "#/store/operate-store";
import { nextStep } from "#/store/tutorial-store";
import { lessonSession } from "./lessonSession";
import { simView, trainView } from "./test-helpers";

const session = await lessonSession(PASSING_LOOP);
const { card, view, runUntil, setRoute } = session;

const WEST = { gx: 0, gy: 0 };
const SIGNAL_1 = { gx: 4, gy: 0 };
const SIGNAL_2 = { gx: 14, gy: 1 };
const SIGNAL_3 = { gx: 20, gy: 0 };
const SIGNAL_4 = { gx: 9, gy: 0 };
const EAST = { gx: 24, gy: 0 };

const noneSetting = () => view().pendingRoute === null;

beforeEach(() => session.begin(passLesson));
afterEach(() => session.end());

describe("the passing loop", () => {
	it("is complete, has nothing wrong with its timetable, and is not offered as a ready-made railway", () => {
		const map = new RailMap();
		deserializeMap(session.railway.map, map);
		expect(getConnectivityReport(map).complete).toBe(true);
		expect(validateTimetable(session.timetable.timetable, map)).toEqual([]);
		expect(SCENARIOS).not.toContain(PASSING_LOOP);
	});
});

describe("doing what the tutorial says", () => {
	it("reaches every step in order, on time and with no long wait", async () => {
		const titles = [card().title];
		const reached = () => titles.push(card().title);

		nextStep();
		reached();
		expect(card().text).toMatch(/^Click Signal 1, then Signal 2/);
		await setRoute(SIGNAL_1, SIGNAL_2);
		reached();
		expect(card().text).toMatch(/^Click Signal 3, then Signal 4/);
		await setRoute(SIGNAL_3, SIGNAL_4);
		reached();
		changeSpeed(1);
		changeSpeed(1);
		runOrPause();
		reached();

		const untilIn = runUntil(() => card().step === 6);
		reached();
		expect(view().trains.map(({ arrived }) => arrived)).toEqual([true, true]);
		expect(card().text).toMatch(/Click Signal 2, then the end .* at East/);
		await setRoute(SIGNAL_2, EAST);
		runUntil(() => /Click Signal 4/.test(card().text));
		await setRoute(SIGNAL_4, WEST);
		runUntil(() => /^Both routes are set/.test(card().text));
		const untilGone = runUntil(() => card().step === 7);
		reached();
		expect(view().counters).toMatchObject({
			onTimeArrivals: 2,
			lateArrivals: 0,
		});
		toggleSummary();
		reached();

		expect(titles).toEqual([
			"Two trains, one line",
			"Bring in the first train",
			"Bring in the second train",
			"Start the clock",
			"Watch them arrive",
			"Send both trains on",
			"See how you did",
			"That's it",
		]);
		expect(titles).toHaveLength(PASS_STEPS);
		expect(Math.max(untilIn, untilGone)).toBeLessThan(45);
	});
});

describe("doing things in another order", () => {
	it("takes the second train first, and the clock before either", async () => {
		runOrPause();
		expect(card().step).toBe(2);
		await setRoute(SIGNAL_3, SIGNAL_4);
		expect(card().text).toMatch(/^The route is being set/);
		runUntil(noneSetting);
		expect(card().step).toBe(2);
		await setRoute(SIGNAL_1, SIGNAL_2);
		runUntil(() => card().step === 5);
		runUntil(() => card().step === 6, 180);
		await setRoute(SIGNAL_4, WEST);
		expect(card().text).toMatch(/^The route is being set/);
		runUntil(noneSetting);
		await setRoute(SIGNAL_2, EAST);
		runUntil(() => card().step === 7, 240);
	});

	it("lets one train finish its call while the other still waits outside", async () => {
		await setRoute(SIGNAL_1, SIGNAL_2);
		runOrPause();
		runUntil(() => view().trains.some(({ arrived }) => arrived), 180);
		runUntil(() => view().time > 8 * 3600 + 4 * 60, 180);
		expect(card()).toMatchObject({ step: 3, stuck: false });
		await setRoute(SIGNAL_3, SIGNAL_4);
		runUntil(() => card().step === 6, 180);
		expect(card().stuck).toBe(false);
	});

	it("explains a route out of the station before the other train is in", async () => {
		await setRoute(SIGNAL_2, EAST);
		expect(card()).toMatchObject({ step: 2, stuck: false });
		expect(card().text).toMatch(/^A route leads out of the station/);
		toggleRouteCancel();
		await applyOperateIntent({ type: "cancelRoute", at: SIGNAL_2 });
		expect(card().text).toMatch(/^Turn off Cancel \(C\) first/);
		toggleRouteCancel();
		expect(card().text).toMatch(/^Click Signal 1/);
	});

	it("explains a route that stops short", async () => {
		await applyOperateIntent({
			type: "finishRoute",
			from: SIGNAL_1,
			to: { gx: 6, gy: 0 },
			via: [],
			kind: "unrestricted",
		});
		expect(card().text).toMatch(/^That route does not go from Signal 1/);
	});
});

describe("when the lesson cannot go on", () => {
	it("offers a new start, which begins again after the introduction", async () => {
		await setRoute(SIGNAL_1, SIGNAL_2);
		runOrPause();
		useOperateStore.getState().setView({
			...view(),
			trains: [trainView({ headcode: "1T01", status: "crashed" })],
		});
		expect(card()).toMatchObject({ stuck: true, canRestart: true });
		session.open();
		expect(card()).toMatchObject({ step: 2, stuck: false });
	});

	it.each([
		["left without calling", [trainView({ timetableIndex: 2 })], []],
		["was removed before calling", [], ["1T01"]],
	])("offers a new start when a train %s", (_, trains, seen) => {
		const result = passCard(
			{ ...NO_TRAINS_PASSED, seen },
			{
				view: simView({ run: "running", trains }),
				status: "ready",
				cancelArmed: false,
				showSummary: false,
			},
		);
		expect(result.stuck).toBe(true);
	});
});
