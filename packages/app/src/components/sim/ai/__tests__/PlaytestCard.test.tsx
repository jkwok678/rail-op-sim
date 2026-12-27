// @vitest-environment jsdom

import {
	createEmptyTimetable,
	Map as Map_,
	NO_SCORE_MESSAGE,
	PLAYTEST_CAVEAT,
	type PlaytestProgress,
	type PlaytestReport,
	type Service,
} from "@rail-op-sim/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TimetableEditor } from "#/components/sim/timetable/TimetableEditor";
import { resetTimetablePlaytest } from "#/hooks/useTimetablePlaytest";
import { playtestClient } from "#/host/playtest-client";
import { showCellCloseUp } from "#/lib/showOnMap";
import { useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useTimetableStore } from "#/store/timetable-store";

vi.mock("#/editor/placement", () => ({
	placement: { current: { map: new Map_() } },
}));
vi.mock("#/lib/showOnMap", () => ({
	showCellCloseUp: vi.fn(),
}));
vi.mock("#/host/playtest-client", () => ({
	playtestClient: {
		run: vi.fn(),
		dispose: vi.fn(),
	},
}));
vi.mock("@rail-op-sim/shared", async (original) => ({
	...(await original<typeof import("@rail-op-sim/shared")>()),
	getLocationNames: () => [],
	validateTimetable: () => [],
}));

const RAILWAY = {
	connected: true,
	complete: true,
	total: 3,
	dangling: 0,
	unnamed: 0,
	unpairedLinked: 0,
	undirected: 0,
	brokenRoutes: 0,
	issues: [],
};

const service = (ref: string): Service => ({
	ref,
	actions: [
		{ kind: "startNewService", time: 0, fromRef: "9Z99" },
		{ kind: "changeDirection", time: 0 },
	],
});

function deferredRun() {
	let resolveReport: (report: PlaytestReport) => void = () => {};
	let rejectReport: (error: Error) => void = () => {};
	const cancel = vi.fn();
	const promise = new Promise<PlaytestReport>((resolve, reject) => {
		resolveReport = resolve;
		rejectReport = reject;
	});
	return {
		handle: { promise, cancel },
		cancel,
		resolve: resolveReport,
		reject: rejectReport,
	};
}

const RICH_REPORT: PlaytestReport = {
	window: {
		startTime: 21600,
		endTime: 25200,
		reachedTime: 24000,
		truncated: false,
		aborted: true,
	},
	score: { scored: true, percent: 82, rating: "Good" },
	counts: {
		onTimeArrivals: 4,
		lateArrivals: 1,
		earlyArrivals: 1,
		onTimeDeps: 5,
		lateDeps: 1,
		onTimeExits: 3,
		lateExits: 0,
		earlyExits: 0,
		missedStops: 1,
		spads: 1,
		crashes: 0,
		derailments: 0,
		trainsStarted: 6,
		trainsFinished: 4,
		trainsRemoved: 1,
	},
	incidents: {
		count: 2,
		items: [
			{
				kind: "spad",
				time: 22200,
				ref: "1A01",
				headcode: "1A03",
				cell: { gx: 7, gy: 3 },
				nearLocation: null,
				message: "SPAD: 1A03 PASSED SIGNAL AT DANGER",
			},
			{
				kind: "removed",
				time: 22300,
				ref: "2B01",
				headcode: "2B01",
				cell: null,
				nearLocation: null,
				message: "2B01 removed from railway by signaller",
			},
		],
	},
	worstLate: [
		{
			ref: "1A01",
			headcode: "1A01",
			location: "Ashfield",
			booked: 21900,
			actual: 22260,
			lateMins: 6,
		},
	],
	stuckTrains: [
		{
			ref: "2B01",
			headcode: "2B01",
			cell: { gx: 4, gy: 2 },
			nearLocation: "Midtown",
			waitReason: "signal",
			waitedMins: 8.5,
		},
	],
	unreached: {
		count: 1,
		items: [
			{
				ref: "2B01",
				headcode: "2B01",
				status: "running",
				location: "Ashfield",
				booked: 24600,
			},
		],
	},
	topRefusals: [{ command: "setRoute(4,2)", count: 3 }],
	caveat: PLAYTEST_CAVEAT,
};

const panel = () =>
	screen.queryByRole("region", { name: "Timetable playtest" });
const testButton = () => screen.getByRole("button", { name: "Test timetable" });

beforeEach(() => {
	resetTimetablePlaytest();
	useEditorStore.setState({ trackStatus: RAILWAY });
	useTimetableStore.setState({
		timetable: {
			...createEmptyTimetable(),
			services: [service("1A01"), service("2B01")],
		},
		issues: [],
		selectedServiceRef: null,
	});
});

afterEach(() => {
	resetTimetablePlaytest();
	cleanup();
	vi.clearAllMocks();
	useEditorStore.setState({ trackStatus: null });
});

it.each([
	[
		"Build a railway first",
		() => useEditorStore.setState({ trackStatus: null }),
	],
	[
		"Write a timetable first",
		() => useTimetableStore.setState({ timetable: createEmptyTimetable() }),
	],
])("does not run when blocked: %s", (reason, setup) => {
	setup();
	render(<TimetableEditor />);
	const btn = testButton();
	expect(btn.getAttribute("aria-disabled")).toBe("true");
	expect(btn.title).toContain(reason);
	fireEvent.click(btn);
	expect(playtestClient.run).not.toHaveBeenCalled();
	expect(panel()).toBeNull();
});

it("opens, shows progress, cancels, and switches duration presets", async () => {
	const first = deferredRun();
	const second = deferredRun();
	vi.mocked(playtestClient.run)
		.mockReturnValueOnce(first.handle)
		.mockReturnValueOnce(second.handle);

	render(<TimetableEditor />);
	fireEvent.click(testButton());
	expect(panel()).not.toBeNull();
	expect(playtestClient.run).toHaveBeenCalledTimes(1);
	expect(
		vi.mocked(playtestClient.run).mock.calls[0]?.[2]?.durationMinutes,
	).toBe(60);

	const onProgress = vi.mocked(playtestClient.run).mock.calls[0]?.[2]
		?.onProgress;
	const progress: PlaytestProgress = {
		currentTime: 23400,
		startTime: 21600,
		endTime: 25200,
		fraction: 0.5,
		trainsRunning: 2,
		elapsedWallMs: 50,
	};
	act(() => onProgress?.(progress));

	const bar = screen.getByRole("progressbar", { name: "Playtest progress" });
	expect(bar.getAttribute("aria-valuenow")).toBe("50");
	expect(panel()?.textContent).toContain("06:30 / 07:00");
	expect(panel()?.textContent).toContain("2 running");

	fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
	expect(first.cancel).toHaveBeenCalledTimes(1);

	await act(async () => {
		first.resolve({
			...RICH_REPORT,
			score: { scored: false, message: NO_SCORE_MESSAGE },
		});
		await first.handle.promise;
	});
	expect(panel()?.textContent).toContain("Partial, cancelled: 40 of 60 min");
	expect(panel()?.textContent).toContain(NO_SCORE_MESSAGE);

	fireEvent.click(screen.getByRole("button", { name: "Full timetable" }));
	fireEvent.click(screen.getByRole("button", { name: "Run" }));
	expect(
		vi.mocked(playtestClient.run).mock.calls[1]?.[2]?.durationMinutes,
	).toBe("full");
	expect(vi.mocked(playtestClient.run).mock.calls[1]?.[2]?.maxWallMs).toBe(
		null,
	);
	await act(async () => {
		second.resolve({
			...RICH_REPORT,
			window: { ...RICH_REPORT.window, truncated: true, aborted: false },
		});
		await second.handle.promise;
	});
	expect(panel()?.textContent).toContain("Partial, time limit: 40 of 60 min");
});

it("renders full report details and links services and map cells", async () => {
	const run = deferredRun();
	vi.mocked(playtestClient.run).mockReturnValueOnce(run.handle);

	render(<TimetableEditor />);
	fireEvent.click(testButton());
	await act(async () => {
		run.resolve(RICH_REPORT);
		await run.handle.promise;
	});

	expect(panel()?.textContent).toContain("82% — Good");
	expect(panel()?.textContent).toContain("Missed stops: 1");
	expect(panel()?.textContent).toContain("SPADs: 1");
	expect(panel()?.textContent).toContain(PLAYTEST_CAVEAT);

	expect(panel()?.textContent).toContain("Removed: 1");
	const incidents = within(screen.getByRole("region", { name: "Incidents" }));
	expect(incidents.getByText("Incidents (2)")).toBeTruthy();
	fireEvent.click(incidents.getByRole("button", { name: "1A03" }));
	expect(useTimetableStore.getState().selectedServiceRef).toBe("1A01");
	fireEvent.click(incidents.getByRole("button", { name: "(7, 3)" }));
	expect(showCellCloseUp).toHaveBeenCalledExactlyOnceWith({ gx: 7, gy: 3 });
	vi.mocked(showCellCloseUp).mockClear();
	expect(
		incidents.getByText("2B01 removed from railway by signaller"),
	).toBeTruthy();

	const worst = within(
		screen.getByRole("region", { name: "Worst late trains" }),
	);
	fireEvent.click(worst.getByRole("button", { name: "1A01" }));
	expect(useTimetableStore.getState().selectedServiceRef).toBe("1A01");

	const stuck = within(screen.getByRole("region", { name: "Stuck trains" }));
	fireEvent.click(stuck.getByRole("button", { name: "2B01" }));
	expect(useTimetableStore.getState().selectedServiceRef).toBe("2B01");
	fireEvent.click(stuck.getByRole("button", { name: "Midtown" }));
	expect(showCellCloseUp).toHaveBeenCalledExactlyOnceWith({ gx: 4, gy: 2 });

	const unreached = within(
		screen.getByRole("region", { name: "Unreached services" }),
	);
	expect(unreached.getByText("Overdue, not reached (1)")).toBeTruthy();

	const refusals = within(
		screen.getByRole("region", { name: "Refused commands" }),
	);
	expect(refusals.getByText("setRoute(4,2)")).toBeTruthy();
	expect(refusals.getByText("3")).toBeTruthy();
});

it("shows error alerts, out-of-date banner, closes, and resets on timetable load", async () => {
	const failing = deferredRun();
	const next = deferredRun();
	vi.mocked(playtestClient.run)
		.mockReturnValueOnce(failing.handle)
		.mockReturnValueOnce(next.handle);

	render(<TimetableEditor />);
	fireEvent.click(testButton());
	await act(async () => {
		failing.reject(new Error("worker failed"));
		await failing.handle.promise.catch(() => {});
	});
	expect(screen.getByRole("alert").textContent).toContain("worker failed");

	fireEvent.click(screen.getByRole("button", { name: "Run" }));
	await act(async () => {
		next.resolve(RICH_REPORT);
		await next.handle.promise;
	});
	expect(screen.queryByRole("status")).toBeNull();

	act(() => useTimetableStore.getState().setTitle("Sunday", new Map_()));
	expect(screen.getByRole("status").textContent).toContain("Out of date");

	fireEvent.click(screen.getByRole("button", { name: "Close playtest" }));
	expect(panel()).toBeNull();

	const inFlight = deferredRun();
	vi.mocked(playtestClient.run).mockReturnValueOnce(inFlight.handle);
	fireEvent.click(testButton());
	expect(panel()).not.toBeNull();

	act(() =>
		useTimetableStore
			.getState()
			.replaceTimetable(createEmptyTimetable(), new Map_()),
	);
	expect(inFlight.cancel).toHaveBeenCalledTimes(1);
	expect(panel()).toBeNull();
});

it("cancels an in-flight playtest when leaving timetable mode", () => {
	useModeStore.setState({ mode: "timetable" });
	const inFlight = deferredRun();
	vi.mocked(playtestClient.run).mockReturnValueOnce(inFlight.handle);

	render(<TimetableEditor />);
	fireEvent.click(testButton());
	act(() => useModeStore.setState({ mode: "railway" }));
	expect(inFlight.cancel).toHaveBeenCalledTimes(1);
});
