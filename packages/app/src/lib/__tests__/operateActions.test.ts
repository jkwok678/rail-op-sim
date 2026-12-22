import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	applyOperateIntent,
	changeSpeed,
	keepRoute,
	lockRoute,
	runOrPause,
	toggleRouteCancel,
} from "#/lib/operateActions";
import { useOperateStore } from "#/store/operate-store";
import { simView } from "./test-helpers";

const sent = vi.hoisted((): unknown[] => []);
const quiet = vi.hoisted((): unknown[] => []);
const answer = vi.hoisted((): { ok: boolean; canLock?: true } => ({
	ok: true,
}));
vi.mock("#/store/sim-bridge", () => ({
	quietSimCommand: async (cmd: unknown) => {
		sent.push(cmd);
		quiet.push(cmd);
		return { ok: true };
	},
	simCommand: async (cmd: unknown) => {
		sent.push(cmd);
		if (answer.ok) return { ok: true };
		return answer.canLock
			? { ok: false, message: "no", canLock: true }
			: { ok: false, message: "no" };
	},
}));

const at = { gx: 2, gy: 0 };
const to = { gx: 6, gy: 0 };

beforeEach(() => {
	sent.length = 0;
	quiet.length = 0;
	answer.ok = true;
	delete answer.canLock;
	useOperateStore.getState().reset();
});

describe("clock actions", () => {
	it("runs a stopped clock and pauses a running one", () => {
		useOperateStore.setState({ view: simView({ run: "prestart" }) });
		runOrPause();
		useOperateStore.setState({ view: simView({ run: "running" }) });
		runOrPause();
		expect(sent).toEqual([{ type: "run" }, { type: "pause" }]);
	});

	it("steps the speed from the one shown", () => {
		useOperateStore.setState({ view: simView({ speed: 4 }) });
		changeSpeed(-1);
		expect(sent).toEqual([{ type: "setSpeed", speed: 2 }]);
	});

	it("arms and disarms route cancelling", () => {
		toggleRouteCancel();
		expect(useOperateStore.getState().cancelArmed).toBe(true);
		toggleRouteCancel();
		expect(useOperateStore.getState().cancelArmed).toBe(false);
	});
});

describe("applyOperateIntent", () => {
	it("remembers a route start the engine accepts", async () => {
		await applyOperateIntent({ type: "startRoute", at, kind: "auto" });
		expect(sent).toEqual([{ type: "checkRouteStart", at, kind: "auto" }]);
		expect(useOperateStore.getState().routeStart).toEqual(at);
	});

	it("forgets nothing when a start is refused", async () => {
		answer.ok = false;
		await applyOperateIntent({ type: "startRoute", at, kind: "auto" });
		expect(useOperateStore.getState().routeStart).toBeNull();
	});

	it("clears the start and via points once a route is set, and keeps them if refused", async () => {
		const via = [{ gx: 9, gy: 9 }];
		useOperateStore.setState({ routeStart: at, routeVia: via });
		answer.ok = false;
		const finish = {
			type: "finishRoute",
			from: at,
			to,
			via,
			kind: "preferred",
		} as const;
		await applyOperateIntent(finish);
		expect(useOperateStore.getState().routeStart).toEqual(at);
		expect(useOperateStore.getState().routeVia).toEqual(via);
		answer.ok = true;
		await applyOperateIntent(finish);
		expect(sent.at(-1)).toEqual({
			type: "setRoute",
			from: at,
			to,
			via,
			kind: "preferred",
		});
		expect(useOperateStore.getState().routeStart).toBeNull();
		expect(useOperateStore.getState().routeVia).toEqual([]);
	});

	it("pins a via point without asking the engine", async () => {
		useOperateStore.setState({ routeStart: at });
		await applyOperateIntent({ type: "addVia", at: to });
		await applyOperateIntent({ type: "addVia", at });
		expect(useOperateStore.getState().routeVia).toEqual([to, at]);
		expect(sent).toEqual([]);
	});

	it("abandons a half-made route without asking the engine", async () => {
		useOperateStore.setState({ routeStart: at, notice: "old" });
		await applyOperateIntent({ type: "abandonRoute" });
		expect(sent).toEqual([]);
		expect(useOperateStore.getState()).toMatchObject({
			routeStart: null,
			notice: null,
		});
	});

	it("cancels routes and throws points", async () => {
		await applyOperateIntent({ type: "cancelRoute", at });
		await applyOperateIntent({ type: "togglePoints", at });
		await applyOperateIntent({ type: "toggleCrossing", at });
		await applyOperateIntent({ type: "callOn", at });
		await applyOperateIntent({ type: "none" });
		expect(sent).toEqual([
			{ type: "cancelRoute", at },
			{ type: "togglePoints", at },
			{ type: "toggleCrossing", at },
			{ type: "callOn", at },
		]);
	});

	it("opens and closes the train menu without talking to the engine", async () => {
		await applyOperateIntent({
			type: "openTrainMenu",
			trainId: 5,
			screenX: 80,
			screenY: 160,
		});
		expect(useOperateStore.getState().trainMenu).toEqual({
			trainId: 5,
			screenX: 80,
			screenY: 160,
		});
		await applyOperateIntent({ type: "none" });
		expect(useOperateStore.getState().trainMenu).toBeNull();
		expect(sent).toEqual([]);
	});
});

describe("locking a route that is too close to stop for", () => {
	const lockPrompt = () => useOperateStore.getState().lockPrompt;

	it("offers a lock only when the engine says one would work", async () => {
		answer.ok = false;
		await applyOperateIntent({ type: "cancelRoute", at });
		expect(lockPrompt()).toBeNull();
		answer.canLock = true;
		await applyOperateIntent({ type: "cancelRoute", at });
		expect(lockPrompt()).toEqual({ at, clockWasRunning: false });
		expect(sent).toEqual([
			{ type: "cancelRoute", at },
			{ type: "cancelRoute", at },
		]);
	});

	it("never offers one for a cancel that worked", async () => {
		await applyOperateIntent({ type: "cancelRoute", at });
		expect(lockPrompt()).toBeNull();
	});

	it("sends the same cancel again at the same cell with a lock, and closes", async () => {
		answer.ok = false;
		answer.canLock = true;
		useOperateStore.setState({ cancelArmed: true });
		await applyOperateIntent({ type: "cancelRoute", at });
		sent.length = 0;
		answer.ok = true;
		await lockRoute();
		expect(sent).toEqual([{ type: "cancelRoute", at, lock: true }]);
		expect(lockPrompt()).toBeNull();
		expect(useOperateStore.getState().cancelArmed).toBe(true);
	});

	it("sends nothing when the route is kept", async () => {
		answer.ok = false;
		answer.canLock = true;
		useOperateStore.setState({ cancelArmed: true });
		await applyOperateIntent({ type: "cancelRoute", at });
		sent.length = 0;
		keepRoute();
		await lockRoute();
		expect(sent).toEqual([]);
		expect(lockPrompt()).toBeNull();
		expect(useOperateStore.getState().cancelArmed).toBe(true);
	});

	describe("with the clock running", () => {
		const offer = async () => {
			useOperateStore.setState({ view: simView({ run: "running" }) });
			answer.ok = false;
			answer.canLock = true;
			await applyOperateIntent({ type: "cancelRoute", at });
			answer.ok = true;
		};

		it("stops the clock while it asks", async () => {
			await offer();
			expect(sent).toEqual([{ type: "cancelRoute", at }, { type: "pause" }]);
			expect(lockPrompt()).toEqual({ at, clockWasRunning: true });
		});

		it("locks before the clock runs on, whichever answer comes first", async () => {
			await offer();
			sent.length = 0;
			await lockRoute();
			expect(sent).toEqual([
				{ type: "cancelRoute", at, lock: true },
				{ type: "run" },
			]);
		});

		it("runs the clock on when the route is kept, once", async () => {
			await offer();
			sent.length = 0;
			keepRoute();
			keepRoute();
			expect(sent).toEqual([{ type: "run" }]);
		});

		it("leaves the notice to the cancel, which the signaller did give", async () => {
			await offer();
			await lockRoute();
			expect(quiet).toEqual([{ type: "pause" }, { type: "run" }]);
		});

		it("does not start the clock of a session opened since", async () => {
			await offer();
			useOperateStore.getState().reset();
			sent.length = 0;
			keepRoute();
			await lockRoute();
			expect(sent).toEqual([]);
		});
	});

	it("is closed when the session is reset", async () => {
		answer.ok = false;
		answer.canLock = true;
		await applyOperateIntent({ type: "cancelRoute", at });
		useOperateStore.getState().reset();
		expect(lockPrompt()).toBeNull();
	});
});
