import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	applyOperateIntent,
	changeSpeed,
	chooseRouteKind,
	holdClockForWarnings,
	jumpClock,
	keepRoute,
	lockRoute,
	runOrPause,
	savePerformanceLog,
	setAllAutoRoutes,
	toggleCallOn,
	toggleRouteCancel,
} from "#/lib/operateActions";
import { useOperateStore } from "#/store/operate-store";
import { useTimetableStore } from "#/store/timetable-store";
import { simView } from "./test-helpers";

const sent = vi.hoisted((): unknown[] => []);
const quiet = vi.hoisted((): unknown[] => []);
const fullLog = vi.hoisted(
	(): { value: { lines: unknown[]; cut: boolean } | null } => ({ value: null }),
);
const saved = vi.hoisted((): { blob: Blob; name: string }[] => []);
vi.mock("#/lib/documentFile", async (importOriginal) => ({
	...(await importOriginal<typeof import("#/lib/documentFile")>()),
	downloadBlob: (blob: Blob, name: string) => saved.push({ blob, name }),
}));
const primed = vi.hoisted(() => vi.fn());
vi.mock("#/lib/warningSound", () => ({
	primeWarningSound: primed,
}));
const answer = vi.hoisted((): { ok: boolean; canLock?: true } => ({
	ok: true,
}));
const quietAnswer = vi.hoisted((): { ok: boolean } => ({ ok: true }));
vi.mock("#/store/sim-bridge", () => ({
	fetchFullLog: async () => fullLog.value,
	quietSimCommand: async (cmd: unknown) => {
		sent.push(cmd);
		quiet.push(cmd);
		return quietAnswer.ok
			? { ok: true }
			: { ok: false, message: "already running" };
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
	saved.length = 0;
	primed.mockClear();
	fullLog.value = null;
	answer.ok = true;
	quietAnswer.ok = true;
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

	it("primes warning audio on operate gestures other than runOrPause", async () => {
		useOperateStore.setState({ view: simView({ run: "paused", speed: 1 }) });
		changeSpeed(1);
		expect(primed).toHaveBeenCalledTimes(1);
		jumpClock(5);
		expect(primed).toHaveBeenCalledTimes(2);
		chooseRouteKind("auto");
		expect(primed).toHaveBeenCalledTimes(3);
		await setAllAutoRoutes();
		expect(primed).toHaveBeenCalledTimes(4);
		toggleRouteCancel();
		expect(primed).toHaveBeenCalledTimes(5);
		toggleCallOn();
		expect(primed).toHaveBeenCalledTimes(6);
		await applyOperateIntent({ type: "togglePoints", at });
		expect(primed).toHaveBeenCalledTimes(7);
		await applyOperateIntent({ type: "none" });
		expect(primed).toHaveBeenCalledTimes(7);
	});
});

describe("warning hover clock hold", () => {
	it("clears the hold when the player toggles run/pause while hovering", () => {
		useOperateStore.setState({ view: simView({ run: "running" }) });
		holdClockForWarnings(true);
		useOperateStore.setState({ view: simView({ run: "paused" }) });
		sent.length = 0;
		runOrPause();
		expect(sent).toEqual([{ type: "run" }]);
		expect(useOperateStore.getState().clockHeldByWarnings).toBe(false);
		holdClockForWarnings(false);
		expect(sent).toEqual([{ type: "run" }]);
	});

	it("clears the hold when runOrPause pauses before the hover-pause shows", () => {
		useOperateStore.setState({ view: simView({ run: "running" }) });
		holdClockForWarnings(true);
		sent.length = 0;
		runOrPause();
		expect(sent).toEqual([{ type: "pause" }]);
		expect(useOperateStore.getState().clockHeldByWarnings).toBe(false);
		holdClockForWarnings(false);
		expect(sent).toEqual([{ type: "pause" }]);
	});

	it("clears an in-flight hover resume when runOrPause is pressed", () => {
		useOperateStore.setState({ view: simView({ run: "running" }) });
		holdClockForWarnings(true);
		useOperateStore.setState({ view: simView({ run: "paused" }) });
		holdClockForWarnings(false);
		expect(useOperateStore.getState().warningResume).toBe("sent");
		sent.length = 0;
		runOrPause();
		expect(useOperateStore.getState().warningResume).toBe("none");
		expect(sent).toEqual([{ type: "run" }]);
		holdClockForWarnings(true);
		expect(sent).toEqual([{ type: "run" }]);
	});

	it("re-pauses while a hover-triggered run is in flight and clears once running arrives", async () => {
		useOperateStore.setState({ view: simView({ run: "running" }) });
		holdClockForWarnings(true);
		useOperateStore.setState({ view: simView({ run: "paused" }) });
		holdClockForWarnings(false);
		expect(useOperateStore.getState().warningResume).toBe("sent");
		await Promise.resolve();
		expect(useOperateStore.getState().warningResume).toBe("acked");
		// why: re-entering before the view updates to running still re-pauses.
		holdClockForWarnings(true);
		expect(sent).toEqual([
			{ type: "pause" },
			{ type: "run" },
			{ type: "pause" },
		]);
		expect(useOperateStore.getState().warningResume).toBe("none");
		expect(useOperateStore.getState().clockHeldByWarnings).toBe(true);

		// why: once the clock reports running after an acked resume, warningResume resets.
		holdClockForWarnings(false);
		await Promise.resolve();
		expect(useOperateStore.getState().warningResume).toBe("acked");
		useOperateStore.getState().setView(simView({ run: "running" }));
		expect(useOperateStore.getState().warningResume).toBe("none");
	});

	it("does not clear warningResume on an older running view update before run is acked", () => {
		useOperateStore.setState({ view: simView({ run: "running" }) });
		holdClockForWarnings(true);
		holdClockForWarnings(false);
		expect(useOperateStore.getState().warningResume).toBe("sent");
		useOperateStore.getState().setView(simView({ run: "running" }));
		expect(useOperateStore.getState().warningResume).toBe("sent");
		useOperateStore.getState().setView(simView({ run: "paused" }));
		sent.length = 0;
		holdClockForWarnings(true);
		expect(sent).toEqual([{ type: "pause" }]);
	});

	it("clears warningResume when the hover-triggered run is refused", async () => {
		useOperateStore.setState({ view: simView({ run: "running" }) });
		holdClockForWarnings(true);
		useOperateStore.setState({ view: simView({ run: "paused" }) });
		quietAnswer.ok = false;
		holdClockForWarnings(false);
		await Promise.resolve();
		expect(useOperateStore.getState().warningResume).toBe("none");
		sent.length = 0;
		holdClockForWarnings(true);
		expect(sent).toEqual([]);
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

describe("saving the performance log", () => {
	it("downloads the whole log, then the summary", async () => {
		useOperateStore.setState({
			view: simView({ time: 6 * 3600 + 600, run: "running" }),
		});
		fullLog.value = {
			lines: [
				{ time: 1, level: "info", text: "06:00:01: 1A01 created at Bay" },
			],
			cut: false,
		};
		await savePerformanceLog();
		const [file] = saved;
		expect(file?.name).toMatch(/^Log \d\d-\d\d-\d{4} \d\d\.\d\d\.\d\d.*\.txt$/);
		expect(file?.blob.type).toBe("text/plain");
		const text = await file?.blob.text();
		expect(text).toContain("06:00:01: 1A01 created at Bay");
		expect(text).toContain("Performance summary:");
		expect(text?.startsWith("Performance Log:\n")).toBe(true);
		expect(useOperateStore.getState().notice).toBeNull();
	});

	it("names the timetable in the file", async () => {
		useOperateStore.setState({ view: simView() });
		useTimetableStore.setState({
			timetable: {
				...useTimetableStore.getState().timetable,
				title: "Peak",
			},
		});
		fullLog.value = { lines: [], cut: false };
		await savePerformanceLog();
		expect(saved[0]?.name).toMatch(/; Peak\.txt$/);
		expect(await saved[0]?.blob.text()).toContain("Timetable: Peak\n");
	});

	it("says so, and saves nothing, when the engine cannot give the log", async () => {
		useOperateStore.setState({ view: simView() });
		await savePerformanceLog();
		expect(saved).toEqual([]);
		expect(useOperateStore.getState().notice).toMatch(/^Nothing was saved\./);
	});

	it("does nothing before there is a view", async () => {
		fullLog.value = { lines: [], cut: false };
		await savePerformanceLog();
		expect(saved).toEqual([]);
	});
});
