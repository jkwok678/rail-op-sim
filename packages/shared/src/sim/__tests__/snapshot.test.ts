import { describe, expect, it } from "vitest";
import { createEngine } from "../engine";
import {
	InvalidSnapshotError,
	parseEngineSnapshot,
	SNAPSHOT_LOG_LIMIT,
} from "../snapshot";
import { cell, line, nameCells, service, t, timetable } from "./fixtures";

function scenario() {
	const map = line("X-P-P-X");
	nameCells(map, [2], "Ashfield");
	nameCells(map, [4], "Barton");
	const tt = timetable([
		service("1A01", [
			{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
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
	]);
	return { map, tt };
}

describe("engine snapshots", () => {
	it("resume paused at the same clock time, with the train and log", () => {
		const { map, tt } = scenario();
		const first = createEngine({ map, timetable: tt });
		first.handle({ type: "run" });
		first.advance(90);
		const snap = parseEngineSnapshot(
			JSON.parse(JSON.stringify(first.snapshot())),
		);

		const resumed = createEngine({ map, timetable: tt, snapshot: snap });
		expect(resumed.state.time).toBe(first.state.time);
		expect(resumed.state.run).toBe("paused");
		expect(resumed.state.trains).toEqual(first.state.trains);
		expect(resumed.drainLog()).toEqual(first.drainLog());
	});

	it("finishes the run the same way as an uninterrupted engine", () => {
		const { map, tt } = scenario();
		const straight = createEngine({ map, timetable: tt });
		straight.handle({ type: "run" });
		straight.advance(90);
		const snap = straight.snapshot();
		straight.advance(600);

		const resumed = createEngine({ map, timetable: tt, snapshot: snap });
		resumed.handle({ type: "run" });
		resumed.advance(600);
		expect(resumed.state.counters).toEqual(straight.state.counters);
		expect(resumed.state.runs).toEqual(straight.state.runs);
		expect(resumed.drainLog()).toEqual(straight.drainLog());
	});

	it("dispatches pending runs and repeats after resuming identically to an uninterrupted engine", () => {
		const map = line("X-----X");
		const tt = timetable([
			service(
				"1A01",
				[
					{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
					{ kind: "finishExit", time: t("06:05"), exits: [cell(6)] },
				],
				{ repeat: { intervalMinutes: 2, headcodeIncrement: 2, count: 2 } },
			),
			service("1B01", [
				{ kind: "startNew", time: t("06:01"), rear: cell(2), front: cell(3) },
				{ kind: "finishRemainHere" },
			]),
			service("1C01", [
				{ kind: "startNew", time: t("06:02"), rear: cell(2), front: cell(3) },
				{ kind: "finishRemainHere" },
			]),
		]);
		const straight = createEngine({ map, timetable: tt });
		straight.handle({ type: "run" });
		straight.advance(90);
		const snap = parseEngineSnapshot(
			JSON.parse(JSON.stringify(straight.snapshot())),
		);
		straight.advance(300);

		const resumed = createEngine({ map, timetable: tt, snapshot: snap });
		resumed.handle({ type: "run" });
		resumed.advance(300);
		expect(resumed.state.trains).toEqual(straight.state.trains);
		expect(resumed.state.runs).toEqual(straight.state.runs);
		expect(resumed.state.counters).toEqual(straight.state.counters);
		expect(resumed.drainLog()).toEqual(straight.drainLog());
	});

	it("keeps a part-step of time, so a resumed engine steps on the same tick", () => {
		const { map, tt } = scenario();
		const straight = createEngine({ map, timetable: tt });
		straight.handle({ type: "run" });
		straight.advance(0.05);
		const resumed = createEngine({
			map,
			timetable: tt,
			snapshot: straight.snapshot(),
		});
		resumed.handle({ type: "run" });
		straight.advance(0.05);
		resumed.advance(0.05);
		expect(resumed.state.time).toBe(straight.state.time);
	});

	it("loads a snapshot saved before the part-step was kept", () => {
		const { map, tt } = scenario();
		const { carry: _, ...state } = createEngine({
			map,
			timetable: tt,
		}).snapshot().state;
		const snap = parseEngineSnapshot({ state, log: [] });
		expect(snap.state.carry).toBe(0);
	});

	it("is a copy the engine does not keep writing to", () => {
		const { map, tt } = scenario();
		const engine = createEngine({ map, timetable: tt });
		engine.handle({ type: "run" });
		const snap = engine.snapshot();
		engine.advance(60);
		expect(snap.state.time).toBe(t("06:00"));
	});

	it("keeps only the newest log lines", () => {
		const { map, tt } = scenario();
		const engine = createEngine({ map, timetable: tt });
		const snap = engine.snapshot();
		const lines = Array.from({ length: SNAPSHOT_LOG_LIMIT + 5 }, (_, i) => ({
			time: i,
			level: "info" as const,
			text: `line ${i}`,
		}));
		const resumed = createEngine({
			map,
			timetable: tt,
			snapshot: { ...snap, log: lines },
		});
		const kept = resumed.snapshot().log;
		expect(kept).toHaveLength(SNAPSHOT_LOG_LIMIT);
		expect(kept.at(-1)?.text).toBe(`line ${SNAPSHOT_LOG_LIMIT + 4}`);
	});

	describe("the full log", () => {
		const manyLines = (n: number) =>
			Array.from({ length: n }, (_, i) => ({
				time: i,
				level: "info" as const,
				text: `line ${i}`,
			}));

		it("holds every line the engine has, past what a snapshot keeps", () => {
			const { map, tt } = scenario();
			const snap = createEngine({ map, timetable: tt }).snapshot();
			const engine = createEngine({
				map,
				timetable: tt,
				snapshot: { ...snap, log: manyLines(SNAPSHOT_LOG_LIMIT + 5) },
			});
			expect(engine.fullLog().lines).toHaveLength(SNAPSHOT_LOG_LIMIT + 5);
			expect(engine.fullLog().cut).toBe(false);
			expect(engine.snapshot().logCut).toBe(true);
			expect(engine.snapshot().log).toHaveLength(SNAPSHOT_LOG_LIMIT);
		});

		it("says it is cut after a resume from a snapshot that was", () => {
			const { map, tt } = scenario();
			const snap = createEngine({ map, timetable: tt }).snapshot();
			const resumed = createEngine({
				map,
				timetable: tt,
				snapshot: { ...snap, log: manyLines(10), logCut: true },
			});
			expect(resumed.fullLog()).toMatchObject({ cut: true });
			expect(resumed.fullLog().lines).toHaveLength(10);
			expect(resumed.snapshot().logCut).toBe(true);
		});

		it("is not cut while the engine has all its lines", () => {
			const { map, tt } = scenario();
			const engine = createEngine({ map, timetable: tt });
			engine.handle({ type: "run" });
			engine.advance(90);
			expect(engine.snapshot().logCut).toBe(false);
			expect(engine.fullLog().cut).toBe(false);
			expect(engine.fullLog().lines).toEqual(engine.drainLog());
		});

		it("is taken as cut from an old session whose log was at the limit", () => {
			const { map, tt } = scenario();
			const { state } = createEngine({ map, timetable: tt }).snapshot();
			expect(parseEngineSnapshot({ state, log: [] }).logCut).toBe(false);
			expect(
				parseEngineSnapshot({ state, log: manyLines(SNAPSHOT_LOG_LIMIT) })
					.logCut,
			).toBe(true);
			expect(parseEngineSnapshot({ state, log: [], logCut: true }).logCut).toBe(
				true,
			);
		});
	});

	it("refuses a snapshot taken on another railway", () => {
		const { map, tt } = scenario();
		const snap = createEngine({ map, timetable: tt }).snapshot();
		const other = line("X-P-P-P-P-X");
		expect(() =>
			createEngine({ map: other, timetable: tt, snapshot: snap }),
		).toThrow(InvalidSnapshotError);
	});

	it("refuses data that is not a snapshot", () => {
		expect(() => parseEngineSnapshot({ state: { time: "soon" } })).toThrow(
			InvalidSnapshotError,
		);
	});
});
