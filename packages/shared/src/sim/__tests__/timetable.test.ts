import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import type { Action } from "../../railway/timetable/types";
import { indexServices } from "../serviceIndex";
import {
	expandRuns,
	runDue,
	timetableEntries,
	timetableStepState,
} from "../timetable";
import type { RouteKind } from "../types";
import {
	CELL,
	cell,
	engineFor,
	frontCell,
	line,
	nameCells,
	passingLoop,
	service,
	t,
	timetable,
} from "./fixtures";

/** Exits at 0 and 6, platforms Ashfield at 2 and Barton at 4. */
function twoStations() {
	const map = line("X-P-P-X");
	nameCells(map, [2], "Ashfield");
	nameCells(map, [4], "Barton");
	return map;
}

/** Exit at 0, a two-cell terminus platform at 3–4, buffers at 5. */
function terminus() {
	const map = line("X--PP]");
	nameCells(map, [3, 4], "Terminus");
	return map;
}

const enter = (time: string, rear = 0, front = 1): Action => ({
	kind: "startNew",
	time: t(time),
	rear: cell(rear),
	front: cell(front),
});

function runLog(
	map: ReturnType<typeof line>,
	tt: ReturnType<typeof timetable>,
	seconds = 3600,
) {
	const engine = engineFor(map, tt);
	engine.handle({ type: "run" });
	engine.advance(seconds);
	return { engine, log: engine.drainLog().map((l) => l.text) };
}

describe("a through service", () => {
	it("enters, calls at each station, and leaves on time", () => {
		const { engine, log } = runLog(
			twoStations(),
			timetable([
				service("1A01", [
					enter("06:00"),
					{
						kind: "stop",
						location: "Ashfield",
						arrive: t("06:01"),
						depart: t("06:02"),
					},
					{
						kind: "stop",
						location: "Barton",
						arrive: t("06:03"),
						depart: t("06:04"),
					},
					{ kind: "finishExit", time: t("06:05"), exits: [cell(6)] },
				]),
			]),
		);
		expect(log).toEqual([
			"06:00:00: 1A01 entered railway at (0, 0)",
			expect.stringMatching(/^06:00:\d\d: 1A01 arrived at Ashfield on time$/),
			"06:02:00: 1A01 departed from Ashfield on time",
			expect.stringMatching(/^06:02:\d\d: 1A01 arrived at Barton on time$/),
			"06:04:00: 1A01 departed from Barton on time",
			expect.stringMatching(
				/^06:04:\d\d: 1A01 left railway at \(6, 0\) on time$/,
			),
		]);
		expect(engine.state.trains).toHaveLength(0);
		expect(engine.state.counters).toMatchObject({
			onTimeArrivals: 2,
			onTimeDeps: 2,
			onTimeExits: 1,
		});
		expect(engine.state.runs[0]?.status).toBe("done");
	});

	it("passes a location it is booked to pass", () => {
		const { log } = runLog(
			twoStations(),
			timetable([
				service("1A01", [
					enter("06:00"),
					{ kind: "pass", time: t("06:00"), location: "Ashfield" },
					{ kind: "finishExit", time: t("06:05"), exits: [cell(6)] },
				]),
			]),
		);
		expect(log[1]).toMatch(/1A01 passed Ashfield on time$/);
	});

	it("logs a stop it ran past as missed", () => {
		const { engine, log } = runLog(
			twoStations(),
			timetable([
				service("1A01", [
					enter("06:00"),
					{
						kind: "stop",
						location: "Barton",
						arrive: t("06:03"),
						depart: t("06:04"),
					},
					{
						kind: "stop",
						location: "Ashfield",
						arrive: t("06:05"),
						depart: t("06:06"),
					},
					{ kind: "finishExit", time: t("06:10"), exits: [cell(6)] },
				]),
			]),
		);
		expect(log).toContain("06:00:00: 1A01 entered railway at (0, 0)");
		expect(
			log.some((l) => /ERROR: 1A01 missed its stop at Barton/.test(l)),
		).toBe(true);
		expect(engine.state.counters.missedStops).toBe(1);
	});

	it("reports leaving by an exit it was not booked to", () => {
		const { engine } = runLog(
			twoStations(),
			timetable([
				service("1A01", [
					enter("06:00"),
					{ kind: "finishExit", time: t("06:05"), exits: [cell(0)] },
				]),
			]),
		);
		expect(engine.state.counters.incorrectExits).toBe(1);
	});
});

describe("a terminus turnaround", () => {
	it("arrives, becomes the next service, reverses and leaves", () => {
		const { engine, log } = runLog(
			terminus(),
			timetable([
				service("1A01", [
					enter("06:00"),
					{ kind: "stop", location: "Terminus", arrive: t("06:03") },
					{ kind: "finishNewService", time: t("06:05"), nextRef: "2B01" },
				]),
				{
					ref: "2B01",
					description: "Back out",
					actions: [
						{ kind: "startNewService", time: t("06:05"), fromRef: "1A01" },
						{ kind: "changeDirection", time: t("06:06") },
						{ kind: "stop", location: "Terminus", depart: t("06:08") },
						{ kind: "finishExit", time: t("06:12"), exits: [cell(0)] },
					],
				},
			]),
		);
		expect(log).toEqual([
			"06:00:00: 1A01 entered railway at (0, 0)",
			expect.stringMatching(/1A01 arrived at Terminus \d minutes? early$/),
			"06:05:00: 1A01 became new service 2B01 at Terminus",
			"06:06:00: 2B01 changed direction at Terminus",
			"06:08:00: 2B01 departed from Terminus on time",
			expect.stringMatching(
				/2B01 left railway at \(0, 0\) \d+ minutes? early$/,
			),
		]);
		expect(engine.state.trains).toHaveLength(0);
	});

	it("leaves no route in the platform for the next arrival to be refused by", () => {
		const map = line("X->--PP-]");
		nameCells(map, [5, 6], "Terminus");
		const engine = engineFor(
			map,
			timetable([
				service("1A01", [
					enter("06:00"),
					{ kind: "stop", location: "Terminus", arrive: t("06:03") },
					{ kind: "finishNewService", time: t("06:05"), nextRef: "2B01" },
				]),
				{
					ref: "2B01",
					actions: [
						{ kind: "startNewService", time: t("06:05"), fromRef: "1A01" },
						{ kind: "changeDirection", time: t("06:06") },
						{ kind: "stop", location: "Terminus", depart: t("06:08") },
						{ kind: "finishExit", time: t("06:12"), exits: [cell(0)] },
					],
				},
			]),
		);
		const routeIn = () =>
			engine.handle({
				type: "setRoute",
				via: [],
				from: cell(2),
				to: cell(8),
				kind: "preferred",
			});
		expect(routeIn()).toEqual({ ok: true });
		engine.handle({ type: "run" });
		engine.advance(5 * 60);
		// The train stands short of the buffers, so the route still holds the cells ahead of it.
		expect(frontCell(engine, defined(engine.state.trains[0], "train"))).toEqual(
			cell(6),
		);
		expect(engine.view().routes[0]?.segs.map((s) => s.gx)).toEqual([7, 8]);

		engine.advance(3600);
		expect(engine.state.trains).toHaveLength(0);
		expect(engine.view().routes).toEqual([]);
		expect(routeIn()).toEqual({ ok: true });
	});

	it("starts a train standing in the platform and keeps the minimum gap", () => {
		const { log } = runLog(
			terminus(),
			timetable([
				service("1A01", [
					enter("06:00", 3, 4),
					{ kind: "stop", location: "Terminus", depart: t("06:00") },
					{ kind: "finishRemainHere" },
				]),
			]),
			120,
		);
		expect(log[0]).toBe("06:00:00: 1A01 created at Terminus");
		// Never before 30 s after the last action.
		expect(log[1]).toBe("06:00:30: 1A01 departed from Terminus on time");
	});
});

describe("the long reference sent with a train", () => {
	const longRefs = (engine: ReturnType<typeof engineFor>) =>
		engine.view().trains.map((train) => train.longServiceRef);

	const leaving = (ref: string, headcodeIncrement: number) =>
		runLog(
			twoStations(),
			timetable([
				service(ref, [enter("06:00", 1, 2), { kind: "finishRemainHere" }], {
					repeat: { intervalMinutes: 10, headcodeIncrement, count: 1 },
				}),
			]),
			5,
		).engine;

	it("is left out when the headcode is the whole reference", () => {
		const [train] = leaving("1A01", 1).view().trains;
		expect(train).toMatchObject({ headcode: "1A01" });
		expect(train).not.toHaveProperty("longServiceRef");
	});

	it("is the whole reference when it is longer", () => {
		expect(longRefs(leaving("5-1A01", 1))).toEqual(["5-1A01"]);
	});

	it.each([
		[1, "5-1A02"],
		[0, "5-1A01"],
	])("ends with the repeat's own headcode, going up by %i", (step, second) => {
		const { engine } = runLog(
			twoStations(),
			timetable([
				service(
					"5-1A01",
					[
						enter("06:00"),
						{ kind: "finishExit", time: t("06:05"), exits: [cell(6)] },
					],
					{
						repeat: {
							intervalMinutes: 10,
							headcodeIncrement: step,
							count: 1,
						},
					},
				),
			]),
			10 * 60 + 5,
		);
		expect(engine.state.trains[0]?.working.repeat).toBe(1);
		expect(longRefs(engine)).toEqual([second]);
	});

	it.each([
		["7-2B01", "7-2B01"],
		["2B01", undefined],
	])("follows a train that becomes %s", (nextRef, after) => {
		const { engine } = runLog(
			terminus(),
			timetable([
				service("5-1A01", [
					enter("06:00"),
					{ kind: "stop", location: "Terminus", arrive: t("06:03") },
					{ kind: "finishNewService", time: t("06:05"), nextRef },
				]),
				{
					ref: nextRef,
					actions: [
						{ kind: "startNewService", time: t("06:05"), fromRef: "5-1A01" },
						{ kind: "finishRemainHere" },
					],
				},
			]),
			60,
		);
		expect(longRefs(engine)).toEqual(["5-1A01"]);
		engine.advance(5 * 60);
		expect(longRefs(engine)).toEqual([after]);
	});
});

describe("repeats and blocked entries", () => {
	it("runs each repeat with its own headcode", () => {
		const { log } = runLog(
			twoStations(),
			timetable([
				service(
					"1A01",
					[
						enter("06:00"),
						{ kind: "finishExit", time: t("06:05"), exits: [cell(6)] },
					],
					{ repeat: { intervalMinutes: 10, headcodeIncrement: 2, count: 1 } },
				),
			]),
		);
		expect(log.filter((l) => l.includes("entered railway"))).toEqual([
			"06:00:00: 1A01 entered railway at (0, 0)",
			"06:10:00: 1A03 entered railway at (0, 0)",
		]);
	});

	it("waits for a blocked entry and reports it once", () => {
		const { engine, log } = runLog(
			twoStations(),
			timetable([
				service("1A01", [enter("06:00", 1, 2), { kind: "finishRemainHere" }]),
				service("1B01", [enter("06:00", 1, 2), { kind: "finishRemainHere" }]),
			]),
			300,
		);
		expect(log.filter((l) => l.includes("unable to start"))).toHaveLength(1);
		expect(engine.state.trains).toHaveLength(1);
	});

	it("precomputes due times with repeats and Infinity for missing starts", () => {
		const tt = timetable([
			service(
				"1A01",
				[
					enter("06:00"),
					{ kind: "finishExit", time: t("06:05"), exits: [cell(6)] },
				],
				{ repeat: { intervalMinutes: 10, headcodeIncrement: 2, count: 1 } },
			),
			service("2B01", [
				{
					kind: "startNewShuttle",
					time: t("06:15"),
					rear: cell(0),
					front: cell(1),
					otherRef: "2B02",
				},
				{ kind: "finishRemainHere" },
			]),
		]);
		const runs = [
			...expandRuns(tt),
			{
				ref: "MISSING",
				repeat: 0,
				status: "pending" as const,
				blockedReported: false,
				trainId: null,
			},
			{
				ref: "NO_START",
				repeat: 0,
				status: "pending" as const,
				blockedReported: false,
				trainId: null,
			},
		];
		const services = indexServices(
			timetable([
				...tt.services,
				service("NO_START", [
					{ kind: "startNewService", time: t("06:20"), fromRef: "1A01" },
					{ kind: "finishRemainHere" },
				]),
			]),
		);
		expect(runDue(runs, services)).toEqual([
			t("06:00"),
			t("06:10"),
			t("06:15"),
			Number.POSITIVE_INFINITY,
			Number.POSITIVE_INFINITY,
		]);
	});

	it("keeps a blocked run pending and dispatches it once the start clears", () => {
		const engine = engineFor(
			twoStations(),
			timetable([
				service("1A01", [enter("06:00", 1, 2), { kind: "finishRemainHere" }]),
				service("1B01", [enter("06:01", 1, 2), { kind: "finishRemainHere" }]),
			]),
		);
		engine.handle({ type: "run" });
		engine.advance(120);
		expect(engine.state.runs.map((r) => r.status)).toEqual([
			"running",
			"pending",
		]);
		const blocker = defined(engine.state.trains[0], "blocker");
		expect(blocker.headcode).toBe("1A01");
		expect(engine.handle({ type: "takeControl", trainId: blocker.id })).toEqual(
			{ ok: true },
		);
		expect(engine.handle({ type: "removeTrain", trainId: blocker.id })).toEqual(
			{ ok: true },
		);
		engine.advance(1);
		expect(engine.state.runs.map((r) => r.status)).toEqual(["done", "running"]);
		expect(engine.state.trains.map((tr) => tr.headcode)).toEqual(["1B01"]);
	});

	it("dispatches cleared blocked runs in state.runs order even when an earlier entry was due later", () => {
		const engine = engineFor(
			twoStations(),
			timetable([
				service("1A01", [enter("06:00", 1, 2), { kind: "finishRemainHere" }]),
				service("1B01", [enter("06:02", 1, 2), { kind: "finishRemainHere" }]),
				service("1C01", [enter("06:01", 1, 2), { kind: "finishRemainHere" }]),
			]),
		);
		engine.handle({ type: "run" });
		engine.advance(180);
		expect(engine.state.runs.map((r) => r.status)).toEqual([
			"running",
			"pending",
			"pending",
		]);
		const blocker = defined(engine.state.trains[0], "blocker");
		expect(engine.handle({ type: "takeControl", trainId: blocker.id })).toEqual(
			{ ok: true },
		);
		expect(engine.handle({ type: "removeTrain", trainId: blocker.id })).toEqual(
			{ ok: true },
		);
		engine.advance(1);
		expect(engine.state.runs.map((r) => r.status)).toEqual([
			"done",
			"running",
			"pending",
		]);
		expect(engine.state.trains.map((tr) => tr.headcode)).toEqual(["1B01"]);
		const second = defined(engine.state.trains[0], "second");
		expect(engine.handle({ type: "takeControl", trainId: second.id })).toEqual({
			ok: true,
		});
		expect(engine.handle({ type: "removeTrain", trainId: second.id })).toEqual({
			ok: true,
		});
		engine.advance(1);
		expect(engine.state.runs.map((r) => r.status)).toEqual([
			"done",
			"done",
			"running",
		]);
		expect(engine.state.trains.map((tr) => tr.headcode)).toEqual(["1C01"]);
	});

	describe("a route at the entry", () => {
		const entering = (rear = 0, front = 1) =>
			engineFor(
				line("X->--<-X"),
				timetable([
					service("1A01", [
						enter("06:00", rear, front),
						{ kind: "finishExit", time: t("06:05"), exits: [cell(7)] },
					]),
				]),
			);
		const setRoute = (
			engine: ReturnType<typeof entering>,
			from: number,
			to: number,
			kind: RouteKind = "preferred",
		) =>
			engine.handle({
				type: "setRoute",
				from: cell(from),
				to: cell(to),
				kind,
				via: [],
			});

		it("holds the train while the route is set toward its exit", () => {
			const engine = entering();
			engine.handle({ type: "run" });
			expect(setRoute(engine, 5, 0)).toEqual({ ok: true });
			engine.advance(30);
			expect(engine.state.trains).toHaveLength(0);
			expect(
				engine.drainLog().filter((l) => l.text.includes("unable to start")),
			).toHaveLength(1);

			expect(engine.handle({ type: "cancelRoute", at: cell(5) })).toEqual({
				ok: true,
			});
			engine.advance(1);
			expect(engine.state.trains).toHaveLength(1);
		});

		it("admits the train onto a route set from its exit", () => {
			const engine = entering();
			engine.handle({ type: "run" });
			expect(setRoute(engine, 0, 2)).toEqual({ ok: true });
			engine.advance(1);
			expect(engine.state.trains).toHaveLength(1);
		});

		it("holds a train starting part way along a route set through it", () => {
			const engine = entering(3, 4);
			engine.handle({ type: "run" });
			expect(setRoute(engine, 2, 7)).toEqual({ ok: true });
			engine.advance(30);
			expect(engine.state.trains).toHaveLength(0);
		});

		it("admits a train starting where a route set its way begins", () => {
			const engine = entering(3, 4);
			engine.handle({ type: "run" });
			expect(setRoute(engine, 3, 7, "unrestricted")).toEqual({ ok: true });
			engine.advance(1);
			expect(engine.state.trains).toHaveLength(1);
		});
	});
});

describe("the train list", () => {
	it("says what each train does next", () => {
		const engine = engineFor(
			terminus(),
			timetable([
				service("1A01", [
					enter("06:00", 3, 4),
					{ kind: "stop", location: "Terminus", depart: t("06:05") },
					{ kind: "finishExit", time: t("06:10"), exits: [cell(0)] },
				]),
			]),
		);
		engine.handle({ type: "run" });
		engine.advance(1);
		const firstView = () => defined(engine.view().trains[0], "trains[0]");
		expect(firstView().next).toBe("dep Terminus 06:05");
		const rows = engine.drainTimetables();
		const trainRows = defined(rows[firstView().id], "timetable rows");
		expect(trainRows).toEqual([
			{ time: "06:00", label: "start" },
			{ time: "06:05", label: "dep Terminus" },
			{ time: "06:10", label: "exit" },
		]);
		expect(engine.drainTimetables()).toEqual({});
		expect(
			timetableEntries(trainRows, firstView()).map((e) => e.state),
		).toEqual(["done", "next", "upcoming"]);
		engine.advance(400);
		expect(firstView().next).toBe("exit 06:10");
		expect(engine.drainTimetables()).toEqual({});
		expect(
			timetableEntries(trainRows, firstView()).map((e) => e.state),
		).toEqual(["done", "done", "next"]);
	});
});

/** Four platform cells named Bay, buffers beyond them: room for both portions. */
function bay() {
	const map = line("XPPPP]");
	nameCells(map, [1, 2, 3, 4], "Bay");
	return map;
}

/** A portion service that stays where the split left it. */
function portion(ref: string, fromRef: string) {
	return service(
		ref,
		[
			{ kind: "startFromSplit", time: t("06:00"), fromRef },
			{ kind: "finishRemainHere" },
		],
		{ train: undefined },
	);
}

describe("splits and joins", () => {
	it("splits the front off onto the cells ahead and halves the train", () => {
		const { engine, log } = runLog(
			bay(),
			timetable([
				service("1A01", [
					enter("06:00", 1, 2),
					{ kind: "frontSplit", time: t("06:00"), newRef: "2B01" },
					{ kind: "finishRemainHere" },
				]),
				portion("2B01", "1A01"),
			]),
			60,
		);
		const rear = engine.state.trains.find((tr) => tr.headcode === "1A01");
		const front = engine.state.trains.find((tr) => tr.headcode === "2B01");
		if (!rear || !front)
			throw new Error("the split did not create both portions");
		expect(frontCell(engine, rear).gx).toBe(2);
		expect(frontCell(engine, front).gx).toBe(4);
		expect(rear.massKg).toBe(100_000);
		expect(front.massKg).toBe(100_000);
		expect(front.powerW).toBe(rear.powerW);
		expect(front.brakeRate).toBe(rear.brakeRate);
		expect(rear.lengthM).toBe(100);
		expect(front.lengthM).toBe(100);
		expect(log).toContain(
			"06:00:30: 1A01 split mass%-Power% = 50-50 from front to 2B01 at Bay",
		);
		expect(log).toContain("06:00:30: 2B01 created at Bay");
	});

	it("splits the rear off and leaves the continuing train at the front", () => {
		const { engine, log } = runLog(
			bay(),
			timetable([
				service("1A01", [
					enter("06:00", 1, 2),
					{ kind: "rearSplit", time: t("06:00"), newRef: "2B01" },
					{ kind: "finishRemainHere" },
				]),
				portion("2B01", "1A01"),
			]),
			60,
		);
		const rear = engine.state.trains.find((tr) => tr.headcode === "2B01");
		const front = engine.state.trains.find((tr) => tr.headcode === "1A01");
		if (!rear || !front)
			throw new Error("the split did not create both portions");
		expect(frontCell(engine, rear).gx).toBe(2);
		expect(frontCell(engine, front).gx).toBe(4);
		expect(log).toContain(
			"06:00:30: 1A01 split mass%-Power% = 50-50 from rear to 2B01 at Bay",
		);
	});

	it("shares mass and power as the timetable says", () => {
		const { engine, log } = runLog(
			bay(),
			timetable([
				service("1A01", [
					enter("06:00", 1, 2),
					{
						kind: "rearSplit",
						time: t("06:00"),
						newRef: "2B01",
						massPercent: 70,
						powerPercent: 0,
					},
					{ kind: "finishRemainHere" },
				]),
				portion("2B01", "1A01"),
			]),
			60,
		);
		const by = (headcode: string) =>
			defined(
				engine.state.trains.find((tr) => tr.headcode === headcode),
				headcode,
			);
		const [stays, goes] = [by("1A01"), by("2B01")];
		expect(stays.massKg).toBeCloseTo(60_000);
		expect(goes.massKg).toBeCloseTo(140_000);
		expect(stays.powerW).toBe(2_000_000);
		expect(goes.powerW).toBe(0);
		expect(goes.lengthM).toBeCloseTo(140);
		expect(goes.brakeRate).toBe(stays.brakeRate);
		expect(log).toContain(
			"06:00:30: 1A01 split mass%-Power% = 70-0 from rear to 2B01 at Bay",
		);
	});

	it("holds a split where the location has no room for two trains", () => {
		const map = line("XPP");
		nameCells(map, [1, 2], "Short");
		const { engine, log } = runLog(
			map,
			timetable([
				service("1A01", [
					enter("06:00", 1, 2),
					{ kind: "frontSplit", time: t("06:00"), newRef: "2B01" },
					{ kind: "finishRemainHere" },
				]),
				portion("2B01", "1A01"),
			]),
			120,
		);
		expect(engine.state.trains).toHaveLength(1);
		expect(
			log.filter((l) => l.includes("failed to split - location too short")),
		).toEqual([
			"06:00:30 ERROR: 1A01 failed to split - location too short at Short",
		]);
	});

	it("holds a split while another train stands on the cells it needs", () => {
		const { engine, log } = runLog(
			bay(),
			timetable([
				service("1A01", [
					enter("06:00", 1, 2),
					{ kind: "frontSplit", time: t("06:00"), newRef: "2B01" },
					{ kind: "finishRemainHere" },
				]),
				portion("2B01", "1A01"),
				service("1C01", [enter("06:00", 3, 4), { kind: "finishRemainHere" }]),
			]),
			120,
		);
		expect(engine.state.trains.map((tr) => tr.headcode).sort()).toEqual([
			"1A01",
			"1C01",
		]);
		expect(log.filter((l) => l.includes("unable to split"))).toEqual([
			"06:00:30 WARNING: 1A01 unable to split - other train obstructing at Bay",
		]);
	});

	it("lets the front portion leave before the rear when the dwell is long", () => {
		const map = line("X-PPPP]");
		nameCells(map, [2, 3, 4, 5], "Bay");
		const depart = {
			kind: "stop" as const,
			location: "Bay",
			depart: t("06:00"),
			minDwellSeconds: 120,
		};
		const { engine } = runLog(
			map,
			timetable([
				service("1A01", [
					enter("06:00"),
					{ kind: "stop", location: "Bay", arrive: t("06:00") },
					{ kind: "frontSplit", time: t("06:00"), newRef: "2B01" },
					depart,
					{ kind: "finishRemainHere" },
				]),
				service(
					"2B01",
					[
						{ kind: "startFromSplit", time: t("06:00"), fromRef: "1A01" },
						depart,
						{ kind: "finishRemainHere" },
					],
					{ train: undefined },
				),
			]),
			100,
		);
		const releaseAt = (headcode: string) => {
			const train = engine.state.trains.find((tr) => tr.headcode === headcode);
			return defined(train?.working.releaseAt, `${headcode} releaseAt`);
		};
		expect(releaseAt("1A01") - releaseAt("2B01")).toBe(30);
	});

	it("couples an adjacent train on and drops it from the railway", () => {
		const { engine, log } = runLog(
			bay(),
			timetable([
				service("1A01", [
					enter("06:00", 1, 2),
					{ kind: "joinedBy", time: t("06:00"), otherRef: "1B01" },
					{ kind: "finishRemainHere" },
				]),
				service("1B01", [
					enter("06:00", 3, 4),
					{ kind: "finishJoin", time: t("06:00"), otherRef: "1A01" },
				]),
			]),
			60,
		);
		expect(engine.state.trains.map((tr) => tr.headcode)).toEqual(["1A01"]);
		expect(engine.state.trains[0]?.massKg).toBe(400_000);
		expect(engine.state.trains[0]?.powerW).toBe(4_000_000);
		expect(engine.state.runs.find((r) => r.ref === "1B01")?.status).toBe(
			"done",
		);
		expect(log).toContain("06:00:30: 1A01 joined by 1B01 at Bay");
	});

	it("counts a split the train ran past as a missed event", () => {
		const { engine, log } = runLog(
			twoStations(),
			timetable([
				service("1A01", [
					enter("06:00"),
					{ kind: "frontSplit", time: t("06:01"), newRef: "2B01" },
					{ kind: "finishExit", time: t("06:05"), exits: [cell(6)] },
				]),
				portion("2B01", "1A01"),
			]),
		);
		expect(engine.state.counters.otherMissedEvents).toBe(1);
		expect(log.some((l) => /ERROR: 1A01 failed to split at/.test(l))).toBe(
			true,
		);
	});

	it("halves lengthM on split and restores it when joined again", () => {
		const map = line("X-PPPPPP]");
		nameCells(map, [2, 3, 4, 5, 6, 7], "Bay");
		const { engine } = runLog(
			map,
			timetable([
				service("1A01", [
					enter("06:00", 2, 3),
					{ kind: "frontSplit", time: t("06:00"), newRef: "2B01" },
					{ kind: "joinedBy", time: t("06:02"), otherRef: "2B01" },
					{ kind: "finishRemainHere" },
				]),
				service(
					"2B01",
					[
						{ kind: "startFromSplit", time: t("06:00"), fromRef: "1A01" },
						{ kind: "finishJoin", time: t("06:02"), otherRef: "1A01" },
					],
					{ train: undefined },
				),
			]),
			180,
		);
		expect(engine.state.trains).toHaveLength(1);
		expect(engine.state.trains[0]?.lengthM).toBe(200);
	});

	it("resets extraDwell when setting off so the next stop uses normal dwell", () => {
		const map = line("X-PPPP--P-X");
		nameCells(map, [2, 3, 4, 5], "Bay");
		nameCells(map, [8], "Park");
		const { log } = runLog(
			map,
			timetable([
				service("1A01", [
					enter("06:00"),
					{ kind: "stop", location: "Bay", arrive: t("06:00") },
					{ kind: "frontSplit", time: t("06:00"), newRef: "2B01" },
					{
						kind: "stop",
						location: "Bay",
						depart: t("06:00"),
						minDwellSeconds: 120,
					},
					{
						kind: "stop",
						location: "Park",
						arrive: t("06:00"),
						depart: t("06:00"),
						minDwellSeconds: 30,
					},
					{ kind: "finishExit", time: t("06:20"), exits: [cell(10)] },
				]),
				service(
					"2B01",
					[
						{ kind: "startFromSplit", time: t("06:00"), fromRef: "1A01" },
						{ kind: "stop", location: "Bay", depart: t("06:00") },
						{ kind: "finishExit", time: t("06:20"), exits: [cell(10)] },
					],
					{ train: undefined },
				),
			]),
			600,
		);
		const sec = (pattern: RegExp) => {
			const entry = log.find((l) => pattern.test(l));
			if (!entry) throw new Error(`Missing log ${pattern}:\n${log.join("\n")}`);
			const [h = 0, m = 0, s = 0] = entry.slice(0, 8).split(":").map(Number);
			return h * 3600 + m * 60 + s;
		};
		const parkArr = sec(/1A01 arrived at Park/);
		const parkDep = sec(/1A01 departed from Park/);
		// why: the log cuts each time to a whole second, so a 30 s stop can read as 31.
		expect(parkDep - parkArr).toBeGreaterThanOrEqual(30);
		expect(parkDep - parkArr).toBeLessThanOrEqual(31);
	});

	it("merges signallerMaxSpeed, reminder and lengthM on couple", () => {
		const map = line("X--PPPP]");
		nameCells(map, [3, 4, 5, 6], "Bay");
		const engine = engineFor(
			map,
			timetable([
				service("1A01", [
					enter("06:00", 3, 4),
					{ kind: "joinedBy", time: t("06:00"), otherRef: "1B01" },
					{ kind: "finishRemainHere" },
				]),
				service("1B01", [
					enter("06:00", 5, 6),
					{ kind: "finishJoin", time: t("06:00"), otherRef: "1A01" },
				]),
			]),
		);
		engine.handle({ type: "run" });
		engine.advance(1);
		const lead = engine.state.trains.find((tr) => tr.headcode === "1A01");
		const partner = engine.state.trains.find((tr) => tr.headcode === "1B01");
		if (!lead || !partner) throw new Error("both trains expected");
		partner.signallerMaxSpeed = 50 / 3.6;
		engine.handle({
			type: "setReminder",
			trainId: partner.id,
			reminder: "Rear portion",
		});
		engine.advance(60);
		expect(engine.state.trains).toHaveLength(1);
		expect(lead.lengthM).toBe(400);
		expect(lead.signallerMaxSpeed).toBeCloseTo(50 / 3.6);
		expect(lead.reminder).toBe("Rear portion");
	});

	it("dwells an approaching finishJoin train behind its partner and couples (unobstructed)", () => {
		const map = line("X--PPPP]");
		nameCells(map, [3, 4, 5, 6], "Bay");
		const { engine, log } = runLog(
			map,
			timetable([
				service("1A01", [
					enter("06:00", 5, 6),
					{ kind: "joinedBy", time: t("06:00"), otherRef: "1B01" },
					{ kind: "finishRemainHere" },
				]),
				service("1B01", [
					enter("06:00", 0, 1),
					{ kind: "stop", location: "Bay", arrive: t("06:00") },
					{ kind: "finishJoin", time: t("06:00"), otherRef: "1A01" },
				]),
			]),
			120,
		);
		expect(engine.state.trains.map((tr) => tr.headcode)).toEqual(["1A01"]);
		expect(log.some((l) => /1A01 joined by 1B01 at Bay/.test(l))).toBe(true);
	});

	it("lets a finishJoin train call on (§5.13) past a protecting red signal to couple in an occupied platform", () => {
		const map = line("X-<-PPPP]".replace("<", ">"));
		nameCells(map, [4, 5, 6, 7], "Bay");
		const engine = engineFor(
			map,
			timetable([
				service("1A01", [
					enter("06:00", 6, 7),
					{ kind: "joinedBy", time: t("06:00"), otherRef: "2B02" },
					{ kind: "finishRemainHere" },
				]),
				service("2B02", [
					enter("06:00", 0, 1),
					{ kind: "stop", location: "Bay", arrive: t("06:00") },
					{ kind: "finishJoin", time: t("06:00"), otherRef: "1A01" },
				]),
			]),
		);
		engine.handle({ type: "run" });
		engine.advance(60);
		const second = engine.view().trains.find((tr) => tr.headcode === "2B02");
		expect(second?.wait).toBe("signal");
		expect(second?.callingOnAllowed).toBe(true);

		expect(engine.handle({ type: "callOn", at: cell(2) })).toEqual({
			ok: true,
		});
		engine.advance(150);
		expect(engine.state.trains.map((tr) => tr.headcode)).toEqual(["1A01"]);
		expect(engine.state.counters.spads).toBe(0);
		expect(engine.state.counters.crashedTrains).toBe(0);
		const log = engine.drainLog().map((l) => l.text);
		expect(log.some((l) => /1A01 joined by 2B02 at Bay/.test(l))).toBe(true);
	});

	it("holds a split while points ahead lie against it, then splits once points are thrown", () => {
		const map = passingLoop();
		for (const gx of [3, 4, 6]) {
			const tr = map.getTrackAt(gx * CELL, 0);
			if (tr && tr.data.kind === "straight") tr.data.platform1 = true;
		}
		nameCells(map, [3, 4, 5, 6], "Loop");
		const engine = engineFor(
			map,
			timetable([
				service("1A01", [
					enter("06:00", 3, 4),
					{ kind: "frontSplit", time: t("06:00"), newRef: "2B01" },
					{ kind: "finishRemainHere" },
				]),
				portion("2B01", "1A01"),
			]),
		);
		engine.handle({ type: "run" });
		expect(engine.handle({ type: "togglePoints", at: cell(5) })).toEqual({
			ok: true,
		});
		engine.advance(45);
		expect(engine.state.trains).toHaveLength(1);
		let log = engine.drainLog().map((l) => l.text);
		expect(log.filter((l) => l.includes("unable to split"))).toEqual([
			"06:00:30 WARNING: 1A01 unable to split - points set wrongly at Loop",
		]);

		expect(engine.handle({ type: "togglePoints", at: cell(5) })).toEqual({
			ok: true,
		});
		engine.advance(30);
		expect(engine.state.trains.map((tr) => tr.headcode).sort()).toEqual([
			"1A01",
			"2B01",
		]);
		log = engine.drainLog().map((l) => l.text);
		expect(
			log.some((l) =>
				l.includes(
					"1A01 split mass%-Power% = 50-50 from front to 2B01 at Loop",
				),
			),
		).toBe(true);
	});

	it("splits a train that overhangs a one-cell platform, one cell each way", () => {
		const map = line("X--P---X");
		nameCells(map, [3], "Halt");
		const { engine, log } = runLog(
			map,
			timetable([
				service("1A01", [
					enter("06:00", 3, 4),
					{ kind: "frontSplit", time: t("06:00"), newRef: "2B01" },
					{ kind: "finishRemainHere" },
				]),
				portion("2B01", "1A01"),
			]),
			60,
		);
		const frontOf = (headcode: string) =>
			frontCell(
				engine,
				defined(
					engine.state.trains.find((tr) => tr.headcode === headcode),
					headcode,
				),
			).gx;
		expect(frontOf("1A01")).toBe(3);
		expect(frontOf("2B01")).toBe(5);
		expect(log).toContain("06:00:30: 2B01 created at Halt");
	});

	it("counts the stop after a join from when the later train arrived", () => {
		const map = line("X--PPPPPP--X");
		nameCells(map, [3, 4, 5, 6, 7, 8], "Bay");
		const dwell = 300;
		const engine = engineFor(
			map,
			timetable([
				service("1A01", [
					enter("06:00"),
					{ kind: "stop", location: "Bay", arrive: t("06:01") },
					{ kind: "joinedBy", time: t("06:01"), otherRef: "1B01" },
					{
						kind: "stop",
						location: "Bay",
						depart: t("06:01"),
						minDwellSeconds: dwell,
					},
					{ kind: "finishExit", time: t("06:15"), exits: [cell(11)] },
				]),
				service("1B01", [
					enter("06:03"),
					{ kind: "stop", location: "Bay", arrive: t("06:04") },
					{ kind: "finishJoin", time: t("06:04"), otherRef: "1A01" },
				]),
			]),
		);
		engine.handle({ type: "run" });
		const working = (headcode: string) =>
			engine.state.trains.find((tr) => tr.headcode === headcode)?.working;
		engine.advance(170);
		const first = defined(working("1A01")?.arrivedAt, "1A01 arrival");
		let second: number | null = null;
		const joined = () =>
			engine.state.runs.find((r) => r.ref === "1B01")?.status === "done";
		for (let i = 0; i < 300 && !joined(); i++) {
			engine.advance(1);
			second = working("1B01")?.arrivedAt ?? second;
		}
		const later = defined(second, "1B01 arrival");
		expect(later - first).toBeGreaterThan(60);
		expect(engine.state.trains).toHaveLength(1);
		engine.advance(1);
		expect(working("1A01")?.releaseAt).toBeCloseTo(later + dwell);
	});

	it("uses the straddle and behind split layouts when space ahead is limited", () => {
		// straddle: 1 named cell ahead (cell 4) and 1 named cell behind (cell 1)
		const straddleMap = line("XPPPP]");
		nameCells(straddleMap, [1, 2, 3, 4], "Bay");
		const straddled = runLog(
			straddleMap,
			timetable([
				service("1A01", [
					enter("06:00", 2, 3),
					{ kind: "frontSplit", time: t("06:00"), newRef: "2B01" },
					{ kind: "finishRemainHere" },
				]),
				portion("2B01", "1A01"),
			]),
			60,
		);
		const sRear = straddled.engine.state.trains.find(
			(tr) => tr.headcode === "1A01",
		);
		const sFront = straddled.engine.state.trains.find(
			(tr) => tr.headcode === "2B01",
		);
		if (!sRear || !sFront) throw new Error("straddle split missing portion");
		expect(frontCell(straddled.engine, sRear).gx).toBe(2);
		expect(frontCell(straddled.engine, sFront).gx).toBe(4);

		// behind: 0 cells ahead (against buffer 5]), 2 named cells behind (1, 2)
		const behindMap = line("XPPPP]");
		nameCells(behindMap, [1, 2, 3, 4], "Bay");
		const behindRun = runLog(
			behindMap,
			timetable([
				service("1A01", [
					enter("06:00", 3, 4),
					{ kind: "frontSplit", time: t("06:00"), newRef: "2B01" },
					{ kind: "finishRemainHere" },
				]),
				portion("2B01", "1A01"),
			]),
			60,
		);
		const bRear = behindRun.engine.state.trains.find(
			(tr) => tr.headcode === "1A01",
		);
		const bFront = behindRun.engine.state.trains.find(
			(tr) => tr.headcode === "2B01",
		);
		if (!bRear || !bFront) throw new Error("behind split missing portion");
		expect(frontCell(behindRun.engine, bRear).gx).toBe(2);
		expect(frontCell(behindRun.engine, bFront).gx).toBe(4);
	});
});

describe("shuttles", () => {
	const shuttleRepeat = {
		intervalMinutes: 10,
		headcodeIncrement: 1,
		count: 1,
	};

	it("introduces one train, repeats it, then terminates", () => {
		const { engine, log } = runLog(
			bay(),
			timetable([
				service(
					"1A01",
					[
						{
							kind: "startNewShuttle",
							time: t("06:00"),
							rear: cell(1),
							front: cell(2),
							otherRef: "1A01",
						},
						{
							kind: "finishShuttleRemainHere",
							time: t("06:10"),
							otherRef: "1A01",
						},
					],
					{ repeat: shuttleRepeat },
				),
			]),
			1500,
		);
		expect(engine.state.runs).toHaveLength(1);
		expect(log).toContain("06:10:00: 1A01 became new service 1A02 at Bay");
		expect(log).toContain("06:20:00: 1A02 terminated at Bay");
		expect(engine.state.trains).toHaveLength(1);
	});

	it("hands a feeder over to the shuttle it names", () => {
		const { log } = runLog(
			bay(),
			timetable([
				service("1A00", [
					enter("06:00", 1, 2),
					{ kind: "finishToShuttle", time: t("06:00"), nextRef: "1A01" },
				]),
				service(
					"1A01",
					[
						{
							kind: "startShuttle",
							time: t("06:00"),
							fromRef: "1A00",
							otherRef: "1A02",
						},
						{ kind: "stop", location: "Bay", depart: t("06:05") },
						{ kind: "finishRemainHere" },
					],
					{ train: undefined },
				),
			]),
			120,
		);
		expect(log).toContain("06:00:30: 1A00 became new service 1A01 at Bay");
	});

	it("forms the non-repeating service after the last repeat", () => {
		const { log } = runLog(
			bay(),
			timetable([
				service(
					"1A01",
					[
						{
							kind: "startNewShuttle",
							time: t("06:00"),
							rear: cell(1),
							front: cell(2),
							otherRef: "1A01",
						},
						{
							kind: "finishShuttleNewService",
							time: t("06:10"),
							otherRef: "1A01",
							nextRef: "1B01",
						},
					],
					{ repeat: shuttleRepeat },
				),
				service(
					"1B01",
					[
						{
							kind: "startFromShuttle",
							time: t("06:20"),
							fromRef: "1A01",
						},
						{ kind: "finishRemainHere" },
					],
					{ train: undefined },
				),
			]),
			1500,
		);
		expect(log).toContain("06:10:00: 1A01 became new service 1A02 at Bay");
		expect(log).toContain("06:20:00: 1A02 became new service 1B01 at Bay");
	});
});

describe("timetableStepState", () => {
	it("marks passed steps done and the current step next", () => {
		expect(timetableStepState(0, 1, false, "running")).toBe("done");
		expect(timetableStepState(1, 1, false, "running")).toBe("next");
		expect(timetableStepState(2, 1, false, "running")).toBe("upcoming");
	});

	it("has no next step once crashed", () => {
		expect(timetableStepState(1, 1, false, "crashed")).toBe("upcoming");
	});

	it("finishes every step when the working is done and the train finished", () => {
		expect(timetableStepState(2, 1, true, "finished")).toBe("done");
		expect(timetableStepState(2, 1, true, "running")).toBe("upcoming");
	});
});

describe("next arrivals at exits", () => {
	it("lists the earliest run still to enter at each exit", () => {
		const engine = engineFor(
			twoStations(),
			timetable([
				service("2B10", [enter("06:20")]),
				service("1A01", [enter("06:05")], {
					description: "Ashfield stopper",
					repeat: { intervalMinutes: 10, headcodeIncrement: 2, count: 2 },
				}),
				service("1C01", [enter("06:30", 6, 5)]),
				// why: a start inside the railway is not an arrival at an exit.
				service("5D01", [enter("06:01", 2, 3)]),
			]),
		);
		expect(engine.view().arrivals).toEqual([
			{
				gx: 0,
				gy: 0,
				headcode: "1A01",
				description: "Ashfield stopper",
				due: t("06:05"),
			},
			{ gx: 6, gy: 0, headcode: "1C01", description: "", due: t("06:30") },
		]);
	});

	it("moves on to the next repeat once a train has entered", () => {
		const engine = engineFor(
			twoStations(),
			timetable([
				service("1A01", [enter("06:05")], {
					repeat: { intervalMinutes: 10, headcodeIncrement: 2, count: 1 },
				}),
			]),
		);
		engine.handle({ type: "run" });
		engine.advance(6 * 60);
		expect(engine.view().arrivals).toEqual([
			{ gx: 0, gy: 0, headcode: "1A03", description: "", due: t("06:15") },
		]);
		engine.advance(20 * 60);
		expect(engine.view().arrivals).toEqual([]);
	});
});

describe("upcoming trains", () => {
	const exit = (time: string): Action => ({
		kind: "finishExit",
		time: t(time),
		exits: [cell(6)],
	});

	it("lists every run still to start, soonest first, with where it comes from", () => {
		const engine = engineFor(
			twoStations(),
			timetable([
				service("2B10", [enter("06:20"), exit("06:30")]),
				service("1A01", [enter("06:05")], { description: "Stopper" }),
				// why: a second train at the same entry is listed too.
				service("1A09", [enter("06:10")]),
				// why: a start inside the railway is listed, under its place's name.
				service("5D01", [enter("06:01", 2, 3)]),
			]),
		);
		const { upcoming } = engine.view();
		expect(upcoming.map((u) => [u.headcode, u.from])).toEqual([
			["5D01", "Ashfield"],
			["1A01", "(0, 0)"],
			["1A09", "(0, 0)"],
			["2B10", "(0, 0)"],
		]);
		expect(upcoming[1]).toEqual({
			ref: "1A01",
			repeat: 0,
			headcode: "1A01",
			description: "Stopper",
			due: t("06:05"),
			gx: 0,
			gy: 0,
			from: "(0, 0)",
			rows: [{ time: "06:05", label: "start" }],
		});
	});

	it("lists each repeat with its own headcode and times", () => {
		const engine = engineFor(
			twoStations(),
			timetable([
				service("1A01", [enter("06:05"), exit("06:09")], {
					repeat: { intervalMinutes: 10, headcodeIncrement: 2, count: 1 },
				}),
			]),
		);
		const second = defined(engine.view().upcoming[1], "upcoming[1]");
		expect(second).toMatchObject({
			repeat: 1,
			headcode: "1A03",
			due: t("06:15"),
		});
		expect(second.rows).toEqual([
			{ time: "06:15", label: "start" },
			{ time: "06:19", label: "exit" },
		]);
	});

	it("keeps only the soonest 8", () => {
		const engine = engineFor(
			twoStations(),
			timetable([
				service("1A01", [enter("06:05")], {
					repeat: { intervalMinutes: 1, headcodeIncrement: 1, count: 30 },
				}),
			]),
		);
		const { upcoming } = engine.view();
		expect(upcoming.map((u) => u.repeat)).toEqual(
			Array.from({ length: 8 }, (_, i) => i),
		);
	});

	it("is sent when a run starts and not on other steps", () => {
		const engine = engineFor(
			twoStations(),
			timetable([
				service("1A01", [enter("06:05")]),
				service("1A09", [enter("06:20")]),
			]),
		);
		engine.handle({ type: "run" });
		engine.advance(60);
		expect(engine.drainChanges()).not.toHaveProperty("upcoming");
		engine.advance(5 * 60);
		expect(engine.drainChanges().upcoming?.map((u) => u.headcode)).toEqual([
			"1A09",
		]);
		engine.advance(1);
		expect(engine.drainChanges()).not.toHaveProperty("upcoming");
	});
});

describe("a new description or top speed", () => {
	it("takes effect where the train stands and is logged", () => {
		const { engine, log } = runLog(
			twoStations(),
			timetable([
				service("1A01", [
					enter("06:00"),
					{ kind: "stop", location: "Ashfield", arrive: t("06:01") },
					{
						kind: "changeDescription",
						time: t("06:02"),
						description: "Stopping train",
					},
					{ kind: "changeMaxSpeed", time: t("06:03"), maxSpeedKmh: 45 },
					{ kind: "stop", location: "Ashfield", depart: t("06:30") },
					{ kind: "finishExit", time: t("06:35"), exits: [cell(6)] },
				]),
			]),
			600,
		);
		const train = defined(engine.state.trains[0], "trains[0]");
		expect(train.description).toBe("Stopping train");
		expect(train.maxSpeed * 3.6).toBeCloseTo(45);
		expect(log).toContain(
			"06:02:00: 1A01 changed its description to 'Stopping train' at Ashfield",
		);
		expect(log).toContain(
			"06:03:00: 1A01 changed its maximum speed to 45 km/h at Ashfield",
		);
	});
});

describe("a timetable that cannot be worked as written", () => {
	it("drops a train that has nowhere to stand, and says so", () => {
		const { engine, log } = runLog(
			twoStations(),
			timetable([
				service("1A01", [enter("06:00", 1, 4), { kind: "finishRemainHere" }]),
			]),
			10,
		);
		expect(engine.state.trains).toHaveLength(0);
		expect(engine.state.runs[0]?.status).toBe("done");
		expect(log).toEqual([
			expect.stringContaining("1A01 cannot be placed at its start position."),
		]);
	});

	it("holds a train whose next service does not exist, warning once", () => {
		const { engine, log } = runLog(
			bay(),
			timetable([
				service("1A01", [
					enter("06:00", 1, 2),
					{ kind: "finishNewService", time: t("06:01"), nextRef: "9Z99" },
				]),
			]),
			300,
		);
		expect(engine.state.trains[0]?.headcode).toBe("1A01");
		expect(log.filter((l) => l.includes("1A01 is held"))).toHaveLength(1);
	});

	it("keeps a train whole when the service it splits into does not exist", () => {
		const { engine, log } = runLog(
			bay(),
			timetable([
				service("1A01", [
					enter("06:00", 1, 2),
					{ kind: "frontSplit", time: t("06:00"), newRef: "9Z99" },
					{ kind: "finishRemainHere" },
				]),
			]),
			300,
		);
		expect(engine.state.trains).toHaveLength(1);
		expect(engine.state.trains[0]?.lengthM).toBe(200);
		expect(
			log.filter((l) => l.includes("1A01 failed to split - no service 9Z99")),
		).toHaveLength(1);
	});
});

describe("a join whose other train is not there", () => {
	it("warns once that the train is waiting to be joined", () => {
		const { engine, log } = runLog(
			bay(),
			timetable([
				service("1A01", [
					enter("06:00", 1, 2),
					{ kind: "joinedBy", time: t("06:00"), otherRef: "1B01" },
					{ kind: "finishRemainHere" },
				]),
			]),
			300,
		);
		expect(engine.state.trains).toHaveLength(1);
		expect(
			log.filter((l) => l.includes("1A01 waiting to be joined by 1B01 at Bay")),
		).toHaveLength(1);
	});

	it("warns once that the train is waiting to join", () => {
		const { engine, log } = runLog(
			bay(),
			timetable([
				service("1B01", [
					enter("06:00", 1, 2),
					{ kind: "finishJoin", time: t("06:00"), otherRef: "1A01" },
				]),
			]),
			300,
		);
		expect(engine.state.trains).toHaveLength(1);
		expect(
			log.filter((l) => l.includes("1B01 waiting to join 1A01 at Bay")),
		).toHaveLength(1);
	});

	it("couples a train the signaller drives up to it and hands back", () => {
		const map = line("X--PPPP]");
		nameCells(map, [3, 4, 5, 6], "Bay");
		const engine = engineFor(
			map,
			timetable([
				service("1A01", [
					enter("06:00", 5, 6),
					{ kind: "joinedBy", time: t("06:00"), otherRef: "1B01" },
					{ kind: "finishRemainHere" },
				]),
				service("1B01", [
					enter("06:00"),
					{ kind: "finishJoin", time: t("06:00"), otherRef: "1A01" },
				]),
			]),
		);
		engine.handle({ type: "run" });
		engine.advance(1);
		const joining = defined(
			engine.state.trains.find((tr) => tr.headcode === "1B01"),
			"1B01",
		);
		engine.handle({ type: "takeControl", trainId: joining.id });
		engine.handle({ type: "moveForwards", trainId: joining.id });
		engine.advance(180);
		expect(joining.speed).toBe(0);
		expect(frontCell(engine, joining)).toEqual(cell(4));

		expect(
			engine.handle({ type: "restoreTimetable", trainId: joining.id }),
		).toEqual({ ok: true });
		expect(joining.status).toBe("dwelling");
		expect(joining.working.at).toBe("Bay");
		engine.advance(60);
		expect(engine.state.trains.map((tr) => tr.headcode)).toEqual(["1A01"]);
		expect(engine.state.trains[0]?.lengthM).toBe(400);
		expect(engine.state.counters.crashedTrains).toBe(0);
	});
});

describe("the booked rows of a timetable", () => {
	function rowsFor(actions: Action[]) {
		const engine = engineFor(
			bay(),
			timetable([service("1A01", [enter("06:00", 1, 2), ...actions])]),
		);
		engine.handle({ type: "run" });
		engine.advance(1);
		const [rows] = Object.values(engine.drainTimetables());
		return defined(rows, "rows").slice(1);
	}

	it("shows a stop's booked times, or the one it has", () => {
		const location = "Ashfield";
		expect(
			rowsFor([
				{
					kind: "stop",
					location,
					arrive: t("07:00"),
					depart: t("07:02"),
				},
				{ kind: "stop", location, arrive: t("07:10") },
				{ kind: "stop", location, depart: t("07:20") },
				{ kind: "stop", location },
				{ kind: "pass", location, time: t("07:30") },
			]),
		).toEqual([
			{
				time: "07:00–07:02",
				label: "Ashfield",
				split: {
					arrival: { time: "07:00", label: "arr Ashfield" },
					departure: { time: "07:02", label: "dep Ashfield" },
				},
			},
			{ time: "07:10", label: "arr Ashfield" },
			{ time: "07:20", label: "dep Ashfield" },
			{ time: null, label: "Ashfield" },
			{ time: "07:30", label: "pass Ashfield" },
		]);
	});

	it.each<[Action, string]>([
		[{ kind: "changeDirection", time: t("07:00") }, "reverse"],
		[
			{ kind: "changeDescription", time: t("07:00"), description: "Empty" },
			'rename "Empty"',
		],
		[
			{ kind: "changeMaxSpeed", time: t("07:00"), maxSpeedKmh: 45 },
			"max 45 km/h",
		],
		[{ kind: "frontSplit", time: t("07:00"), newRef: "2B01" }, "split → 2B01"],
		[{ kind: "rearSplit", time: t("07:00"), newRef: "2B01" }, "split → 2B01"],
		[
			{ kind: "joinedBy", time: t("07:00"), otherRef: "2B01" },
			"joined by 2B01",
		],
		[{ kind: "finishJoin", time: t("07:00"), otherRef: "2B01" }, "join 2B01"],
		[{ kind: "finishNewService", time: t("07:00"), nextRef: "2B01" }, "→ 2B01"],
		[
			{ kind: "finishToShuttle", time: t("07:00"), nextRef: "2B01" },
			"→ shuttle 2B01",
		],
		[
			{ kind: "finishShuttleRemainHere", time: t("07:00"), otherRef: "2B01" },
			"shuttle ↔ 2B01",
		],
		[
			{
				kind: "finishShuttleNewService",
				time: t("07:00"),
				otherRef: "2B01",
				nextRef: "2C01",
			},
			"shuttle ↔ 2B01 → 2C01",
		],
	])("describes $0.kind", (action, label) => {
		expect(rowsFor([action])).toEqual([{ time: "07:00", label }]);
	});
});
