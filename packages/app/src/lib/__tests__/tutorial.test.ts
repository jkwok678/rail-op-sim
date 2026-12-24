import {
	deserializeMap,
	getConnectivityReport,
	Map as RailMap,
	validateTimetable,
} from "@rail-op-sim/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startEngineHost } from "#/host/engine-host";
import {
	applyOperateIntent,
	changeSpeed,
	lockRoute,
	runOrPause,
	setAllAutoRoutes,
	toggleRouteCancel,
} from "#/lib/operateActions";
import { operateLesson } from "#/lib/operateLesson";
import {
	NOTHING_DONE,
	noteProgress,
	TUTORIAL_STEPS,
	tutorialCard,
} from "#/lib/tutorial";
import { loadScenario } from "#/lib/welcomeActions";
import { SCENARIOS, TUTORIAL } from "#/scenarios";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import {
	closeSimSession,
	openSimSession,
	simCommand,
} from "#/store/sim-bridge";
import {
	beginLesson,
	endTutorial,
	nextStep,
	useTutorialStore,
} from "#/store/tutorial-store";
import { memoryTransports } from "#/transport/__tests__/memory";
import type { EngineToHost, HostToEngine } from "#/transport/types";
import { defined, simView, trainView } from "./test-helpers";

const { railway, timetable } = await loadScenario(
	TUTORIAL,
	TUTORIAL.defaultTimetable,
);

let now = 0;
let frame: () => void = () => {};

/** The real engine host, on a clock the test moves. */
function openSession() {
	const [host, engine] = memoryTransports<HostToEngine, EngineToHost>();
	startEngineHost(
		engine,
		{
			now: () => now,
			schedule: (run) => {
				frame = run;
				return () => {
					frame = () => {};
				};
			},
		},
		() => 0,
	);
	openSimSession(railway.map, timetable.timetable, host);
}

const card = () => defined(useTutorialStore.getState().card, "tutorial");
const step = () => card().step;
const time = () => defined(useOperateStore.getState().view).time;

function runUntil(done: () => boolean, realSeconds = 60): number {
	const from = now;
	while (!done()) {
		if (now - from > realSeconds * 1000) {
			throw new Error(`still at: ${card().title} — ${card().text}`);
		}
		now += 100;
		frame();
	}
	return (now - from) / 1000;
}

const cell = (gx: number) => ({ gx, gy: 0 });
const SIGNAL_1 = 4;
const SIGNAL_2 = 12;
const EAST = 15;

async function setRoute(from: number, to: number) {
	const kind = "preferred";
	await applyOperateIntent({ type: "startRoute", at: cell(from), kind });
	const { routeStart } = useOperateStore.getState();
	await applyOperateIntent({
		type: "finishRoute",
		from: defined(routeStart, "route start"),
		to: cell(to),
		via: [],
		kind,
	});
	expect(useOperateStore.getState().notice).toBeNull();
}

const cancelAt = (gx: number) =>
	applyOperateIntent({ type: "cancelRoute", at: cell(gx) });

const hasRoute = () =>
	defined(useOperateStore.getState().view).routes.length > 0;

beforeEach(() => {
	useModeStore.setState({ mode: "operate", confirmLeaveOperate: () => true });
	openSession();
	beginLesson(operateLesson);
});

afterEach(() => {
	endTutorial();
	closeSimSession();
});

describe("the tutorial's railway", () => {
	it("is complete and its timetable has nothing wrong with it", () => {
		const map = new RailMap();
		deserializeMap(railway.map, map);
		expect(getConnectivityReport(map).complete).toBe(true);
		expect(validateTimetable(timetable.timetable, map)).toEqual([]);
	});

	it("is not offered among the ready-made railways", () => {
		expect(SCENARIOS).not.toContain(TUTORIAL);
	});
});

describe("doing what the tutorial says", () => {
	it("reaches every step in order, with no long wait at the speed it suggests", async () => {
		const titles = [card().title];
		const reached = () => titles.push(card().title);

		nextStep();
		reached();
		await setRoute(SIGNAL_1, SIGNAL_2);
		reached();
		changeSpeed(1);
		changeSpeed(1);
		runOrPause();
		reached();
		expect(useOperateStore.getState().view?.speed).toBe(4);

		const untilCall = runUntil(() => step() === 5);
		expect(time() - timetable.timetable.startTime).toBeCloseTo(55, -1);
		reached();
		expect(useOperateStore.getState().view?.actionsDue).toMatchObject([
			{ headcode: "1T01" },
		]);
		await setRoute(SIGNAL_2, EAST);
		runUntil(() => hasRoute() && card().text.startsWith("The route is set"));
		const untilGone = runUntil(() => step() === 6);
		expect(time() - timetable.timetable.startTime).toBeCloseTo(165, -1);
		reached();

		await setRoute(SIGNAL_1, SIGNAL_2);
		runUntil(hasRoute);
		expect(card().text).toMatch(
			/press Cancel \(C\), then right-click Signal 1/,
		);
		toggleRouteCancel();
		expect(card().text).toMatch(/^Now right-click Signal 1/);
		await cancelAt(SIGNAL_1);
		reached();

		expect(titles).toEqual([
			"Welcome",
			"Set a route",
			"Start the clock",
			"Watch the train call",
			"Let the train leave",
			"Cancel a route",
			"That's it",
		]);
		expect(titles).toHaveLength(TUTORIAL_STEPS);
		expect(card().text).toMatch(/Cancel is still on/);
		expect(Math.max(untilCall, untilGone)).toBeLessThan(30);
	});
});

describe("doing things early or in another order", () => {
	it("passes over what is already done", async () => {
		await setRoute(SIGNAL_1, SIGNAL_2);
		expect(step()).toBe(3);
		await setRoute(SIGNAL_2, EAST);
		runOrPause();
		expect(step()).toBe(4);
		runUntil(() => step() === 5, 120);
		expect(card().text).toMatch(/^The route is set/);
		runUntil(() => step() === 6, 180);
	});

	it("waits at the route when the clock is started first", async () => {
		runOrPause();
		expect(step()).toBe(2);
		runUntil(
			() => useOperateStore.getState().view?.trains[0]?.wait === "signal",
			90,
		);
		expect(card()).toMatchObject({ step: 2, stuck: false });
		await setRoute(SIGNAL_1, SIGNAL_2);
		runUntil(() => step() === 5, 120);
	});

	it("goes back to the route when it is cancelled before the train comes, and does not ask for a cancel again", async () => {
		nextStep();
		await setRoute(SIGNAL_1, SIGNAL_2);
		await cancelAt(SIGNAL_1);
		expect(step()).toBe(2);
		await setRoute(SIGNAL_1, EAST);
		runOrPause();
		runUntil(() => step() === 5, 120);
		runUntil(() => step() === TUTORIAL_STEPS, 180);
	});

	it("works with automatic routes, which stay behind the train", async () => {
		await setAllAutoRoutes();
		runOrPause();
		runUntil(() => step() === 6, 240);
		expect(card().text).toMatch(/right-click/);
		await cancelAt(SIGNAL_1);
		expect(step()).toBe(TUTORIAL_STEPS);
	});

	it("explains a route to the wrong place", async () => {
		await applyOperateIntent({
			type: "finishRoute",
			from: cell(SIGNAL_1),
			to: cell(7),
			via: [],
			kind: "unrestricted",
		});
		expect(card()).toMatchObject({ step: 2 });
		expect(card().text).toMatch(/^That route does not go/);
		await cancelAt(SIGNAL_1);
		expect(card().text).toMatch(/^Click Signal 1/);
	});

	it("says when the clock is paused or Cancel is on", async () => {
		await setRoute(SIGNAL_1, SIGNAL_2);
		runOrPause();
		runOrPause();
		expect(card()).toMatchObject({ step: 4 });
		expect(card().text).toMatch(/The clock is paused/);
		await cancelAt(SIGNAL_1);
		toggleRouteCancel();
		expect(card().text).toMatch(/^Turn off Cancel \(C\) first/);
	});

	const lockWhenFrontAt = async (gx: number) => {
		await setRoute(SIGNAL_1, SIGNAL_2);
		runOrPause();
		runUntil(
			() => useOperateStore.getState().view?.trains[0]?.segs.at(-1)?.gx === gx,
		);
		await cancelAt(gx + 1);
		expect(useOperateStore.getState().lockPrompt).not.toBeNull();
		await lockRoute();
		expect(useOperateStore.getState().view?.lockedRoutes).toHaveLength(1);
	};

	it("goes on after the route is locked under the train", async () => {
		await lockWhenFrontAt(6);
		expect(card()).toMatchObject({ step: 4, stuck: false });
		expect(card().text).toMatch(/stays locked for two minutes/);
		runUntil(() => step() === 5, 120);
		await setRoute(SIGNAL_2, EAST);
		runUntil(() => step() === TUTORIAL_STEPS, 180);
	});

	it("goes on after the route is locked in front of the train", async () => {
		await lockWhenFrontAt(SIGNAL_1 - 1);
		expect(card()).toMatchObject({ step: 2, stuck: false });
		const locked = () =>
			useOperateStore.getState().view?.lockedRoutes.length !== 0;
		runUntil(() => !locked(), 150);
		expect(card().text).not.toMatch(/locked/);
		await setRoute(SIGNAL_1, SIGNAL_2);
		runUntil(() => step() === 5, 120);
	});
});

describe("when the lesson cannot go on", () => {
	it("offers a new start once the train is gone without calling", async () => {
		runOrPause();
		runUntil(() => useOperateStore.getState().view?.trains.length === 1);
		const { view } = useOperateStore.getState();
		const { id: trainId } = defined(view?.trains[0]);
		await simCommand({ type: "takeControl", trainId });
		await simCommand({ type: "stop", trainId });
		runUntil(() => useOperateStore.getState().view?.trains[0]?.speedKmh === 0);
		await simCommand({ type: "removeTrain", trainId });
		expect(card().stuck).toBe(true);
		expect(card().text).toMatch(/Press Start again/);

		openSession();
		expect(card()).toMatchObject({ step: 2, stuck: false });
	});

	it.each(["crashed", "derailed", "spad"] as const)(
		"offers a new start when the train has %s",
		(status) => {
			const view = simView({ run: "running", trains: [trainView({ status })] });
			const session = { view, status: "ready", cancelArmed: false } as const;
			const progress = noteProgress(NOTHING_DONE, null, view);
			expect(tutorialCard(progress, session).stuck).toBe(true);
		},
	);

	it("offers a new start when the stop was skipped or the engine failed", () => {
		const view = simView({ trains: [trainView({ timetableIndex: 2 })] });
		const session = { view, status: "ready", cancelArmed: false } as const;
		expect(tutorialCard(NOTHING_DONE, session).stuck).toBe(true);
		expect(
			tutorialCard(NOTHING_DONE, { ...session, view: null, status: "error" })
				.text,
		).toMatch(/^The simulation stopped/);
	});
});

describe("the end of the tutorial", () => {
	it("comes with leaving operate, and nothing is watched after it", () => {
		useModeStore.getState().setMode("railway");
		expect(useTutorialStore.getState().card).toBeNull();
		useOperateStore.getState().setView(simView({ run: "running" }));
		expect(useTutorialStore.getState().card).toBeNull();
	});

	it("leaves the session as it is when ended by hand", () => {
		const { view } = useOperateStore.getState();
		endTutorial();
		expect(useOperateStore.getState().view).toBe(view);
		expect(useModeStore.getState().mode).toBe("operate");
	});
});
