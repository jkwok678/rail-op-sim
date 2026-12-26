import { expect, it } from "vitest";
import { createEngine } from "../engine";
import { parseEngineSnapshot } from "../snapshot";
import { cell, line, nameCells, service, t, timetable } from "./fixtures";
import savedSession from "./session-2026-12-22.json";

/**
 * `session-2026-12-22.json` was saved by the build at `b74fc71`, before
 * `departures` was added to the state. Never save it again from a newer build:
 * it stands for the sessions people already have.
 *
 * It holds one train under signaller control at a red signal, one dwelling and
 * one still to come, with a set automatic route, part of a preferred one, a
 * route that is still setting, and lowered barriers.
 */
function railway() {
	const map = line("X->-P->-L->-X", {}, { oneWay: true });
	nameCells(map, [4], "Ashfield");
	const call = (
		ref: string,
		enter: string,
		arrive: string,
		depart: string,
		exit: string,
	) =>
		service(ref, [
			{ kind: "startNew", time: t(enter), rear: cell(0), front: cell(1) },
			{
				kind: "stop",
				location: "Ashfield",
				arrive: t(arrive),
				depart: t(depart),
			},
			{ kind: "finishExit", time: t(exit), exits: [cell(12)] },
		]);
	return {
		map,
		timetable: timetable([
			call("1A01", "06:00", "06:01", "06:02", "06:04"),
			call("1A02", "06:03", "06:05", "06:06", "06:08"),
			call("1A03", "06:20", "06:22", "06:23", "06:25"),
		]),
	};
}

it("gives each saved train no reminders on actions", () => {
	const { state } = parseEngineSnapshot(savedSession);
	expect(state.trains.length).toBeGreaterThan(0);
	expect(state.trains.every((tr) => tr.actionReminders.length === 0)).toBe(
		true,
	);
});

it("drops what a saved train no longer keeps", () => {
	const [saved] = savedSession.state.trains;
	expect(saved).toHaveProperty("callingOnAllowed");
	const [train] = parseEngineSnapshot(savedSession).state.trains;
	expect(train).not.toHaveProperty("callingOnAllowed");
});

it("opens a session saved by an older build and plays it to the end", () => {
	const engine = createEngine({
		...railway(),
		snapshot: parseEngineSnapshot(savedSession),
	});
	expect(engine.state.trains.map((train) => train.headcode)).toEqual([
		"1A01",
		"1A02",
	]);

	engine.handle({ type: "run" });
	engine.advance(1);
	const [first] = engine.state.trains;
	engine.handle({ type: "restoreTimetable", trainId: first?.id ?? 0 });
	// why: a preferred route is used up by each train, so the next needs its own.
	for (let next = 0; next < 2; next++) {
		engine.advance(60);
		const reset = engine.handle({
			type: "setRoute",
			from: cell(6),
			to: cell(10),
			kind: "preferred",
			via: [],
		});
		expect(reset).toEqual({ ok: true });
		engine.advance(900);
	}

	expect(engine.state.runs.map((run) => run.status)).toEqual([
		"done",
		"done",
		"done",
	]);
	expect(engine.state.counters.spads).toBe(0);
});
