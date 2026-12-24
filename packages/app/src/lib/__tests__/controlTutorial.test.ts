import type { SimCommand } from "@rail-op-sim/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { trainMenuItems } from "#/components/sim/operate/TrainContextMenu";
import { controlLesson } from "#/lib/controlLesson";
import { CONTROL_STEPS } from "#/lib/controlTutorial";
import {
	applyOperateIntent,
	changeSpeed,
	runOrPause,
	toggleRouteCancel,
} from "#/lib/operateActions";
import { TUTORIAL } from "#/scenarios";
import { simCommand } from "#/store/sim-bridge";
import {
	finishLesson,
	nextStep,
	useTutorialStore,
} from "#/store/tutorial-store";
import { useWelcomeStore } from "#/store/welcome-store";
import { lessonSession } from "./lessonSession";
import { defined } from "./test-helpers";

const session = await lessonSession(TUTORIAL);
const { card, view, runUntil, setRoute } = session;

const SIGNAL_1 = { gx: 4, gy: 0 };
const SIGNAL_2 = { gx: 12, gy: 0 };
const EAST = { gx: 15, gy: 0 };

const train = () => defined(view().trains[0], "train");
const frontAt = () => defined(train().segs.at(-1), "front").gx;

type MenuCommand = Extract<
	SimCommand["type"],
	"takeControl" | "passRed" | "stop" | "restoreTimetable"
>;

/** Only what the card names and the train's own menu offers. */
async function choose(type: MenuCommand) {
	const item = trainMenuItems(train(), 3).find(({ id }) => id === type);
	expect(item?.enabled).toBe(true);
	expect(card().text).toContain(`choose ${item?.label}`);
	expect(await simCommand({ type, trainId: train().id })).toMatchObject({
		ok: true,
	});
}

async function driveIn() {
	changeSpeed(1);
	runOrPause();
	runUntil(() => card().step === 3);
	await choose("takeControl");
	await choose("passRed");
	runUntil(() => card().step === 4);
}

beforeEach(() => session.begin(controlLesson));
afterEach(() => session.end());

describe("doing what the tutorial says", () => {
	it("reaches every step in order", async () => {
		const titles = [card().title];
		const reached = () => titles.push(card().title);
		nextStep();
		reached();
		expect(card().text).toMatch(/^Do not set a route/);
		changeSpeed(1);
		runOrPause();
		expect(card().text).toMatch(/^1T01 is coming in/);
		runUntil(() => card().step === 3);
		reached();
		await choose("takeControl");
		await choose("passRed");
		runUntil(() => card().step === 4);
		reached();
		await choose("stop");
		runUntil(() => train().speedKmh === 0);
		await choose("restoreTimetable");
		reached();
		runUntil(() => card().step === 6);
		reached();
		await setRoute(SIGNAL_2, EAST);
		runUntil(() => card().text.startsWith("The route is set"));
		runUntil(() => card().step === 7, 120);
		reached();
		expect(titles).toEqual([
			"When a timetable is not enough",
			"Let the train stop",
			"Drive past the red signal",
			"Give the train back",
			"Watch the train call",
			"Let the train leave",
			"That's it",
		]);
		expect(titles).toHaveLength(CONTROL_STEPS);
	});

	it("leaves time to read the menu before Elmfield is lost", async () => {
		await driveIn();
		const seconds = runUntil(() => card().stuck);
		expect(seconds).toBeGreaterThan(10);
		expect(card().text).toMatch(/Press Start again/);
	});

	it("still calls when the train is stopped by hand in the platform", async () => {
		await driveIn();
		runUntil(() => frontAt() === 8);
		await choose("stop");
		runUntil(() => train().speedKmh === 0);
		await choose("restoreTimetable");
		runUntil(() => card().step === 6);
	});
});

describe("setting a route from Signal 1", () => {
	it("asks for it to be cancelled first", async () => {
		nextStep();
		await setRoute(SIGNAL_1, SIGNAL_2);
		expect(card()).toMatchObject({ step: 2, stuck: false });
		expect(card().text).toMatch(/^Signal 1 must stay red/);
		toggleRouteCancel();
		await applyOperateIntent({ type: "cancelRoute", at: SIGNAL_1 });
		expect(card().text).toMatch(/^Do not set a route/);
	});

	it("offers a new start once the train has run past on it", async () => {
		await setRoute(SIGNAL_1, SIGNAL_2);
		runOrPause();
		runUntil(() => card().stuck);
		expect(card().text).toMatch(/ran past Signal 1 on a route/);
		session.open();
		expect(card()).toMatchObject({ step: 2, stuck: false });
	});
});

describe("other ways it can end", () => {
	it("offers a new start when the train is removed", async () => {
		runOrPause();
		runUntil(() => card().step === 3);
		await simCommand({ type: "takeControl", trainId: train().id });
		await simCommand({ type: "removeTrain", trainId: train().id });
		expect(card().stuck).toBe(true);
	});

	it("leads on to the ready-made railways", () => {
		finishLesson();
		expect(useTutorialStore.getState().lesson).toBeNull();
		expect(useWelcomeStore.getState()).toMatchObject({
			open: true,
			step: "operate",
		});
	});
});
