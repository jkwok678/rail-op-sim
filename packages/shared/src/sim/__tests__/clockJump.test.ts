import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import type { Action } from "../../railway/timetable/types";
import { SIM_DT } from "../clock";
import type { Engine } from "../engine";
import {
	cell,
	engineFor,
	line,
	nameCells,
	service,
	t,
	timetable,
} from "./fixtures";

const jump = (engine: Engine, minutes: number) =>
	engine.handle({ type: "jumpClock", minutes });

const enter = (time: string): Action => ({
	kind: "startNew",
	time: t(time),
	rear: cell(0),
	front: cell(1),
});

function setRoute(engine: Engine, from: number, to: number) {
	return engine.handle({
		type: "setRoute",
		from: cell(from),
		to: cell(to),
		kind: "preferred",
		via: [],
	});
}

describe("jumping the clock", () => {
	it("moves only the time, by 1, 10 or 60 minutes, and keeps the carry", () => {
		const engine = engineFor(line("X--X"));
		const start = engine.state.time;
		for (const minutes of [1, 10, 60]) {
			expect(jump(engine, minutes)).toEqual({ ok: true });
		}
		expect(engine.state.time).toBe(start + 71 * 60);
		engine.handle({ type: "run" });
		engine.advance(0.25);
		const carry = engine.state.carry;
		engine.handle({ type: "pause" });
		jump(engine, 1);
		expect(engine.state.carry).toBe(carry);
	});

	it("is refused while running, and unless it is a whole number of minutes forward", () => {
		const engine = engineFor(line("X--X"));
		engine.handle({ type: "run" });
		const at = engine.state.time;
		expect(jump(engine, 1).ok).toBe(false);
		engine.handle({ type: "pause" });
		expect(jump(engine, 1.5).ok).toBe(false);
		expect(jump(engine, 0).ok).toBe(false);
		expect(jump(engine, -1).ok).toBe(false);
		expect(engine.state.time).toBe(at);
	});

	it("lets a crossing that was lowering finish on the next step", () => {
		const engine = engineFor(line("X>-L-X"));
		engine.handle({ type: "run" });
		setRoute(engine, 1, 5);
		engine.advance(1);
		expect(engine.view().levelCrossings[0]?.barriers).toBe("lowering");
		engine.handle({ type: "pause" });
		jump(engine, 1);
		engine.handle({ type: "run" });
		engine.advance(SIM_DT);
		expect(engine.view().levelCrossings[0]?.barriers).toBe("down");
	});

	it("counts the jump as time down when the barriers then rise, as RailOS does", () => {
		const engine = engineFor(line("X>-L-X"));
		engine.handle({ type: "run" });
		setRoute(engine, 1, 5);
		engine.advance(31);
		engine.handle({ type: "pause" });
		jump(engine, 10);
		engine.handle({ type: "run" });
		engine.handle({ type: "cancelRoute", at: cell(1) });
		engine.advance(SIM_DT * 2);
		expect(engine.state.counters.excessLcDownMins).toBeGreaterThan(10);
	});

	it("commits a pending route on the next step", () => {
		const engine = engineFor(line("X>----->-X", {}, { oneWay: true }));
		engine.handle({ type: "run" });
		setRoute(engine, 1, 7);
		expect(engine.state.pending).not.toBeNull();
		engine.handle({ type: "pause" });
		jump(engine, 1);
		engine.handle({ type: "run" });
		engine.advance(SIM_DT);
		expect(engine.state.pending).toBeNull();
		expect(engine.state.routes).toHaveLength(1);
	});

	it("brings a service on late when its time was skipped", () => {
		const map = line("X--X");
		const engine = engineFor(
			map,
			timetable([
				service("1A01", [
					enter("06:05"),
					{ kind: "finishExit", time: t("06:09"), exits: [cell(3)] },
				]),
			]),
		);
		jump(engine, 10);
		engine.handle({ type: "run" });
		engine.advance(SIM_DT);
		expect(engine.state.trains).toHaveLength(1);
		expect(
			engine
				.drainLog()
				.map((l) => l.text)
				.some((text) => text.includes("entered railway")),
		).toBe(true);
	});

	it("dispatches multiple skipped runs in state.runs order on the next step", () => {
		const map = line("X-------X");
		const startAt = (time: string, rear: number): Action => ({
			kind: "startNew",
			time: t(time),
			rear: cell(rear),
			front: cell(rear + 1),
		});
		const engine = engineFor(
			map,
			timetable([
				service("1B01", [startAt("06:08", 1), { kind: "finishRemainHere" }]),
				service("1A01", [startAt("06:02", 4), { kind: "finishRemainHere" }]),
				service("1C01", [startAt("06:05", 6), { kind: "finishRemainHere" }]),
			]),
		);
		jump(engine, 10);
		engine.handle({ type: "run" });
		engine.advance(SIM_DT);
		expect(engine.state.trains.map((tr) => tr.headcode)).toEqual([
			"1B01",
			"1A01",
			"1C01",
		]);
		expect(engine.state.runs.map((r) => r.status)).toEqual([
			"running",
			"running",
			"running",
		]);
	});

	it("gives a contended start to the earliest run in state.runs after a jump", () => {
		const map = line("X---X");
		const engine = engineFor(
			map,
			timetable([
				service("1B01", [
					{ kind: "startNew", time: t("06:08"), rear: cell(1), front: cell(2) },
					{ kind: "finishRemainHere" },
				]),
				service("1A01", [
					{ kind: "startNew", time: t("06:02"), rear: cell(1), front: cell(2) },
					{ kind: "finishRemainHere" },
				]),
			]),
		);
		jump(engine, 10);
		engine.handle({ type: "run" });
		engine.advance(SIM_DT);
		expect(engine.state.trains.map((tr) => tr.headcode)).toEqual(["1B01"]);
		expect(engine.state.runs.map((r) => r.status)).toEqual([
			"running",
			"pending",
		]);
	});

	it("lets a dwelling train leave on the next step", () => {
		const map = line("X-P-P-X");
		nameCells(map, [2], "Ashfield");
		const engine = engineFor(
			map,
			timetable([
				service("1A01", [
					enter("06:00"),
					{
						kind: "stop",
						location: "Ashfield",
						arrive: t("06:01"),
						depart: t("06:30"),
					},
					{ kind: "finishExit", time: t("06:40"), exits: [cell(6)] },
				]),
			]),
		);
		engine.handle({ type: "run" });
		setRoute(engine, 0, 6);
		for (let i = 0; i < 1500; i++) {
			engine.advance(SIM_DT);
			const train = engine.state.trains[0];
			if (train?.status === "dwelling") break;
		}
		const train = defined(engine.state.trains[0], "train");
		expect(train.status).toBe("dwelling");
		engine.handle({ type: "pause" });
		jump(engine, 60);
		engine.handle({ type: "run" });
		engine.advance(SIM_DT * 2);
		expect(train.working.at).toBeNull();
		expect(train.status).not.toBe("dwelling");
	});

	it("releases a locked route that came due", () => {
		const engine = engineFor(line("X>----->-----X", {}, { oneWay: true }));
		engine.state.lockedRoutes.push({
			route: { id: "R9", kind: "preferred", segs: [] },
			releaseAt: engine.state.time + 30,
			partOf: null,
		});
		jump(engine, 1);
		expect(engine.state.lockedRoutes).toEqual([]);
	});

	it("logs minutes, hours, and combined jumps at the pre-jump time", () => {
		const engine = engineFor(line("X--X"));
		const cases: [number, string][] = [
			[10, "06:00:00: Timetable clock incremented by 10m"],
			[60, "06:10:00: Timetable clock incremented by 1h"],
			[125, "07:10:00: Timetable clock incremented by 2h 5m"],
		];
		for (const [minutes, expected] of cases) {
			const before = engine.state.time;
			expect(jump(engine, minutes)).toEqual({ ok: true });
			const lines = engine.drainLog();
			expect(lines).toHaveLength(1);
			expect(lines[0]).toEqual({
				time: before,
				level: "info",
				text: expected,
			});
		}
	});

	it("plays the same twice from the same commands", () => {
		const make = () => {
			const engine = engineFor(
				line("X--X"),
				timetable([
					service("1A01", [
						enter("06:05"),
						{ kind: "finishExit", time: t("06:09"), exits: [cell(3)] },
					]),
				]),
			);
			jump(engine, 10);
			engine.handle({ type: "run" });
			engine.advance(30);
			return engine.snapshot();
		};
		expect(make()).toEqual(make());
	});
});

describe("routes at slow clock speeds", () => {
	it("set in the same real time as at x1", () => {
		const engine = engineFor(line("X>----->-X", {}, { oneWay: true }));
		engine.handle({ type: "run" });
		engine.handle({ type: "setSpeed", speed: 0.125 });
		setRoute(engine, 1, 7);
		engine.advance(0.5);
		expect(engine.state.routes).toHaveLength(1);
	});
});
