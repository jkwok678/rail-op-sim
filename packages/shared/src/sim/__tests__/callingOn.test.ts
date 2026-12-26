import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import { Map_ } from "../../railway/map/map";
import { setPreferredDirectionsAlongPath } from "../../railway/map/map-connectivity";
import { createEngine, type Engine } from "../engine";
import {
	CELL,
	cell,
	line,
	nameCells,
	place,
	service,
	t,
	timetable,
} from "./fixtures";
import { checkEveryCall } from "./invariants";

/**
 * Signal at cell 2 protecting a 4-cell platform named Bay (cells 4..7) ending
 * at buffers (cell 8):
 * 0[ - 1 - 2(>) - 3 - 4(Bay) - 5(Bay) - 6(Bay) - 7(Bay) - 8]
 */
function approachMap() {
	const map = line("--<-PPPP]".replace("<", ">"));
	nameCells(map, [4, 5, 6, 7], "Bay");
	return map;
}

/**
 * Signal at cell 2, points at cell 5 ahead of a 4-cell platform named Bay
 * (cells 6..9) ending at buffers (cell 10). The points' diverging leg runs
 * up-right to an exit at (7,1), so a train sent that way misses Bay:
 *
 * ```
 *  row 1:                              (6,1)╱‾ X(7,1)
 *  row 0:  X(0) -(1) >(2) -(3) -(4) SW(5) P(6) P(7) P(8) P(9) ](10)
 * ```
 */
function pointsAheadMap() {
	const map = new Map_();
	place(map, 0, 0, "exit", "EXITLEFT");
	place(map, 1, 0, "straight", "STRAIGHTH");
	place(map, 2, 0, "signal", "SIGNALRIGHT");
	place(map, 3, 0, "straight", "STRAIGHTH");
	place(map, 4, 0, "straight", "STRAIGHTH");
	place(map, 5, 0, "switch", "SWITCH1");
	for (const gx of [6, 7, 8, 9]) {
		place(map, gx, 0, "straight", "STRAIGHTH", true);
	}
	place(map, 10, 0, "buffer", "BUFFERRIGHT");
	place(map, 6, 1, "curved", "CURVE1");
	place(map, 7, 1, "exit", "EXITRIGHT");
	map.makeTrackList();
	nameCells(map, [6, 7, 8, 9], "Bay");
	const at = (gx: number, gy: number) =>
		defined(map.getTrackAt(gx * CELL, gy * CELL), `track at (${gx}, ${gy})`);
	setPreferredDirectionsAlongPath(map, at(0, 0), at(10, 0));
	setPreferredDirectionsAlongPath(map, at(10, 0), at(0, 0));
	at(5, 0).addPreferredDirection(3, 2);
	at(6, 1).addPreferredDirection(6, 5);
	at(7, 1).addPreferredDirection(3, 5);
	return map;
}

/** 1A01 stands in Bay; 2B02 comes to a stand at the red signal at cell 2. */
function waitingAtPointsAhead(): Engine {
	const tt = timetable([
		service("1A01", [
			{ kind: "startNew", time: t("06:00"), rear: cell(8), front: cell(9) },
			{ kind: "stop", arrive: t("06:00"), location: "Bay" },
			{ kind: "finishRemainHere" },
		]),
		service("2B02", [
			{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
			{ kind: "stop", arrive: t("06:05"), location: "Bay" },
			{ kind: "finishRemainHere" },
		]),
	]);
	const engine = checkEveryCall(
		createEngine({ map: pointsAheadMap(), timetable: tt }),
	);
	engine.handle({ type: "run" });
	engine.advance(60);
	return engine;
}

function expectArrivesAtBay(engine: Engine): void {
	engine.advance(180);
	const log = engine.drainLog().map((l) => l.text);
	expect(log.some((l) => l.includes("2B02 arrived at Bay"))).toBe(true);
	expect(log.some((l) => l.includes("2B02 missed its stop"))).toBe(false);
}

describe("calling on (§5.13)", () => {
	it("flags a train stopped at red when an occupied platform lies ahead, and lets it call on at 30 km/h", () => {
		const map = approachMap();
		const tt = timetable([
			service("1A01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(6), front: cell(7) },
				{ kind: "stop", arrive: t("06:00"), location: "Bay" },
				{ kind: "finishRemainHere" },
			]),
			service("2B02", [
				{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
				{ kind: "stop", arrive: t("06:05"), location: "Bay" },
				{ kind: "finishRemainHere" },
			]),
		]);

		const engine = checkEveryCall(createEngine({ map, timetable: tt }));
		engine.handle({ type: "run" });
		engine.advance(60);

		const second = engine.view().trains.find((tr) => tr.headcode === "2B02");
		expect(second?.status).toBe("waiting");
		expect(second?.wait).toBe("signal");
		expect(second?.callingOnAllowed).toBe(true);

		engine.drainChanges();
		const res = engine.handle({ type: "callOn", at: cell(2) });
		expect(res).toEqual({ ok: true });
		// The aspect stays at red, so the calling-on light alone must send the signals.
		expect(engine.drainChanges().signals).toEqual(engine.view().signals);

		const sig = engine.view().signals.find((s) => s.gx === 2);
		expect(sig?.callingOn).toBe(true);
		expect(sig?.aspect).toBe(0);
		expect(engine.view().routes.some((r) => r.kind === "unrestricted")).toBe(
			true,
		);

		let peakKmh = 0;
		for (let i = 0; i < 40; i++) {
			engine.advance(1);
			const view = engine.view().trains.find((tr) => tr.headcode === "2B02");
			if (view) peakKmh = Math.max(peakKmh, view.speedKmh);
		}
		expect(peakKmh).toBeGreaterThan(0);
		expect(peakKmh).toBeLessThanOrEqual(30.05);
		expect(engine.state.counters.spads).toBe(0);

		engine.advance(120);
		expect(engine.state.counters.crashedTrains).toBe(0);
		const log = engine.drainLog().map((l) => l.text);
		expect(log.some((l) => l.includes("2B02 arrived at Bay"))).toBe(true);
		expect(engine.view().signals.find((s) => s.gx === 2)?.callingOn).toBe(
			false,
		);
	});

	it("does not allow calling-on when no train blocks the platform", () => {
		const map = approachMap();
		const tt = timetable([
			service("2B02", [
				{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
				{ kind: "stop", arrive: t("06:05"), location: "Bay" },
				{ kind: "finishRemainHere" },
			]),
		]);
		const engine = checkEveryCall(createEngine({ map, timetable: tt }));
		engine.handle({ type: "run" });
		engine.advance(60);

		const second = engine.view().trains.find((tr) => tr.headcode === "2B02");
		expect(second?.wait).toBe("signal");
		expect(second?.callingOnAllowed).toBe(false);
		expect(engine.handle({ type: "callOn", at: cell(2) }).ok).toBe(false);
	});

	it("rejects calling-on into a facing train that is about to depart rather than held", () => {
		const map = approachMap();
		const tt = timetable([
			service("1A01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(7), front: cell(6) },
				{
					kind: "stop",
					arrive: t("06:00"),
					depart: t("06:10"),
					location: "Bay",
				},
				{ kind: "finishRemainHere" },
			]),
			service("2B02", [
				{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
				{ kind: "stop", arrive: t("06:05"), location: "Bay" },
				{ kind: "finishRemainHere" },
			]),
		]);
		const engine = checkEveryCall(createEngine({ map, timetable: tt }));
		engine.handle({ type: "run" });
		engine.advance(60);

		const second = engine.view().trains.find((tr) => tr.headcode === "2B02");
		expect(second?.wait).toBe("signal");
		expect(second?.callingOnAllowed).toBe(false);
	});

	it("rejects calling-on when another facing signal lies between stop signal and train", () => {
		const map = line("-->>-PPPP]");
		nameCells(map, [5, 6, 7, 8], "Bay");
		const tt = timetable([
			service("1A01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(7), front: cell(8) },
				{ kind: "stop", arrive: t("06:00"), location: "Bay" },
				{ kind: "finishRemainHere" },
			]),
			service("2B02", [
				{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
				{ kind: "stop", arrive: t("06:05"), location: "Bay" },
				{ kind: "finishRemainHere" },
			]),
		]);
		const engine = checkEveryCall(createEngine({ map, timetable: tt }));
		engine.handle({ type: "run" });
		engine.advance(60);

		const second = engine.view().trains.find((tr) => tr.headcode === "2B02");
		expect(second?.wait).toBe("signal");
		expect(second?.callingOnAllowed).toBe(false);
	});

	it.each([
		{ way: "the same way", from: 3, to: 4, allowed: true },
		{ way: "the other way", from: 4, to: 3, allowed: false },
	])("is allowed: $allowed, over a route set $way", ({ from, to, allowed }) => {
		const engine = waitingAtPointsAhead();
		expect(
			engine.handle({
				type: "setRoute",
				via: [],
				from: cell(from),
				to: cell(to),
				kind: "unrestricted",
			}),
		).toEqual({ ok: true });
		engine.advance(10);

		const second = engine.view().trains.find((tr) => tr.headcode === "2B02");
		expect(second?.callingOnAllowed).toBe(allowed);
		expect(engine.handle({ type: "callOn", at: cell(2) }).ok).toBe(allowed);
	});

	it("locks the free track ahead even when an unrestricted route already covers part of it", () => {
		const engine = waitingAtPointsAhead();
		expect(
			engine.handle({
				type: "setRoute",
				via: [],
				from: cell(3),
				to: cell(4),
				kind: "unrestricted",
			}),
		).toEqual({ ok: true });
		engine.advance(10);

		expect(engine.handle({ type: "callOn", at: cell(2) })).toEqual({
			ok: true,
		});
		expect(engine.handle({ type: "togglePoints", at: cell(5) })).toEqual({
			ok: false,
			message: "Those points are locked by a route.",
		});
		expectArrivesAtBay(engine);
	});

	it("lets the calling-on route be cancelled, and the train runs on without it", () => {
		const engine = waitingAtPointsAhead();
		expect(engine.handle({ type: "callOn", at: cell(2) })).toEqual({
			ok: true,
		});
		expect(engine.handle({ type: "cancelRoute", at: cell(2) })).toEqual({
			ok: true,
		});
		expect(engine.state.routes).toEqual([]);
		expect(engine.view().signals.find((s) => s.gx === 2)?.callingOn).toBe(true);
		expectArrivesAtBay(engine);
	});

	it("lets an earlier route the called-on train will run over be cancelled", () => {
		const engine = waitingAtPointsAhead();
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(3),
			to: cell(4),
			kind: "unrestricted",
		});
		engine.advance(10);
		expect(engine.handle({ type: "callOn", at: cell(2) })).toEqual({
			ok: true,
		});
		expect(engine.handle({ type: "cancelRoute", at: cell(3) })).toEqual({
			ok: true,
		});
		expectArrivesAtBay(engine);
	});

	it("still allows cancelling once the called-on train has stopped", () => {
		const engine = waitingAtPointsAhead();
		engine.handle({ type: "callOn", at: cell(2) });
		expectArrivesAtBay(engine);
		const train = engine.state.trains.find((tr) => tr.headcode === "2B02");
		expect(train?.callingOn).toBe(false);
	});

	describe("over a level crossing", () => {
		function crossingMap() {
			const map = line("-->LPPPP]");
			nameCells(map, [4, 5, 6, 7], "Bay");
			return map;
		}

		/**
		 * 1A01 stands in Bay; 2B02 is held at the signal at cell 2, with a
		 * crossing at cell 3 between it and the platform (cells 4..7).
		 */
		function waitingAtCrossing(): Engine {
			const tt = timetable([
				service("1A01", [
					{ kind: "startNew", time: t("06:00"), rear: cell(6), front: cell(7) },
					{ kind: "stop", arrive: t("06:00"), location: "Bay" },
					{ kind: "finishRemainHere" },
				]),
				service("2B02", [
					{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
					{ kind: "stop", arrive: t("06:05"), location: "Bay" },
					{ kind: "finishRemainHere" },
				]),
			]);
			const engine = checkEveryCall(
				createEngine({ map: crossingMap(), timetable: tt }),
			);
			engine.handle({ type: "run" });
			engine.advance(60);
			return engine;
		}

		const second = (engine: Engine) =>
			defined(
				engine.state.trains.find((tr) => tr.headcode === "2B02"),
				"2B02",
			);
		const barriers = (engine: Engine) =>
			engine.view().levelCrossings.map((lc) => lc.barriers);

		it("holds the train at the signal until the barriers are down", () => {
			const engine = waitingAtCrossing();
			expect(engine.handle({ type: "callOn", at: cell(2) })).toEqual({
				ok: true,
			});
			engine.advance(29);
			expect(barriers(engine)).toEqual(["lowering"]);
			expect(second(engine).speed).toBe(0);
			expect(second(engine).callingOn).toBe(true);

			engine.advance(3);
			expect(barriers(engine)).toEqual(["down"]);
			expect(second(engine).speed).toBeGreaterThan(0);

			expectArrivesAtBay(engine);
			expect(engine.state.counters.crashedTrains).toBe(0);
			expect(engine.state.counters.spads).toBe(0);
		});

		it("still holds the train when the session is saved and resumed", () => {
			const engine = waitingAtCrossing();
			engine.handle({ type: "callOn", at: cell(2) });
			engine.advance(10);
			const resumed = checkEveryCall(
				createEngine({
					map: crossingMap(),
					timetable: engine.timetable,
					snapshot: engine.snapshot(),
				}),
			);
			resumed.handle({ type: "run" });
			resumed.advance(15);
			expect(second(resumed).speed).toBe(0);
			resumed.advance(120);
			expect(second(resumed).working.at).toBe("Bay");
			expect(resumed.state.counters.crashedTrains).toBe(0);
		});
	});
});
