import type { TrainView } from "@rail-op-sim/shared";
import { describe, expect, it } from "vitest";
import { buildHoveredExitInfo } from "#/lib/exitInfo";
import { simView } from "./test-helpers";

function train(over: Partial<TrainView> = {}): TrainView {
	return {
		id: 1,
		headcode: "2H07",
		description: "Barton stopper",
		status: "waiting",
		wait: "signal",
		speedKmh: 0,
		segs: [{ gx: 0, gy: 0, entry: 3, exit: 5, from: 0, to: 0 }],
		next: "arr Barton 06:30",
		timetableIndex: 1,
		arrived: false,
		workingDone: false,
		signallerControl: false,
		signallerMode: "stop",
		canRestoreTimetable: false,
		followOnServiceRef: null,
		reminder: null,
		callingOnAllowed: false,
		failed: false,
		...over,
	};
}

const ARRIVAL = {
	gx: 0,
	gy: 0,
	headcode: "1A01",
	description: "Ashfield stopper",
	due: 6 * 3600 + 5 * 60,
};

describe("buildHoveredExitInfo", () => {
	it("shows the next train due at the hovered exit", () => {
		const view = simView({
			time: 6 * 3600,
			run: "running",
			arrivals: [ARRIVAL],
		});
		expect(buildHoveredExitInfo(view, 0, 0, 100, 200)).toEqual({
			next: {
				headcode: "1A01",
				description: "Ashfield stopper",
				statusLabel: "Due 06:05",
			},
			screenX: 100,
			screenY: 200,
		});
	});

	it("says the entry is occupied once the train is overdue", () => {
		const view = simView({
			time: 6 * 3600 + 6 * 60,
			run: "running",
			arrivals: [{ ...ARRIVAL, description: "" }],
		});
		expect(buildHoveredExitInfo(view, 0, 0, 0, 0).next).toEqual({
			headcode: "1A01",
			description: null,
			statusLabel: "Due 06:05 · entry occupied",
		});
	});

	it("does not call an overdue train held before the clock starts", () => {
		const view = simView({
			time: 6 * 3600 + 6 * 60,
			run: "prestart",
			arrivals: [ARRIVAL],
		});
		expect(buildHoveredExitInfo(view, 0, 0, 0, 0).next?.statusLabel).toBe(
			"Due 06:05",
		);
	});

	it("puts a train waiting outside the exit ahead of one still due", () => {
		const view = simView({ trains: [train()], arrivals: [ARRIVAL] });
		expect(buildHoveredExitInfo(view, 0, 0, 0, 0).next).toEqual({
			headcode: "2H07",
			description: "Barton stopper",
			statusLabel: "Waiting to enter",
		});
	});

	it("ignores trains and arrivals at other exits", () => {
		const view = simView({
			trains: [
				train({ segs: [{ gx: 9, gy: 0, entry: 3, exit: 5, from: 0, to: 0 }] }),
				train({
					segs: [{ gx: 0, gy: 0, entry: 3, exit: 5, from: 0, to: 0.4 }],
				}),
			],
			arrivals: [{ ...ARRIVAL, gx: 9 }],
		});
		expect(buildHoveredExitInfo(view, 0, 0, 0, 0).next).toBeNull();
	});
});
