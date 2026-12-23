import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import type { Action } from "../../railway/timetable/types";
import type { LogLine } from "../types";
import {
	cell,
	engineFor,
	line,
	nameCells,
	service,
	t,
	timetable,
} from "./fixtures";

function twoStations() {
	const map = line("X-P-P-X");
	nameCells(map, [2], "Ashfield");
	nameCells(map, [4], "Barton");
	return map;
}

const enter: Action = {
	kind: "startNew",
	time: t("06:00"),
	rear: cell(0),
	front: cell(1),
};

const through = (extra: { warning?: true } = {}): Action[] => [
	enter,
	{
		kind: "stop",
		location: "Ashfield",
		arrive: t("06:01"),
		depart: t("06:02"),
		...extra,
	},
	{ kind: "pass", time: t("06:03"), location: "Barton" },
	{ kind: "finishExit", time: t("06:05"), exits: [cell(6)] },
];

/** why: the rows are the actions, so 0 is the start, 1 the stop, 2 the pass and 3 the exit. */
function started(actions: Action[], seconds = 30) {
	const engine = engineFor(
		twoStations(),
		timetable([service("1A01", actions)]),
	);
	engine.handle({ type: "run" });
	engine.advance(seconds);
	const train = defined(engine.state.trains[0]);
	return { engine, train };
}

const reminders = (lines: LogLine[]) =>
	lines.filter((l) => l.text.includes("REMINDER"));

/** why: the train runs ahead of its booked times, so a test names the line and not the second. */
const body = (l: LogLine | undefined) =>
	l?.text.replace(/^\d\d:\d\d:\d\d /, "");

describe("a reminder on a later action", () => {
	it("is raised in place of the normal line, shown on screen, and counts as usual", () => {
		const plain = started(through());
		plain.engine.advance(600);
		const chosen = started(through());
		expect(
			chosen.engine.handle({
				type: "setActionReminder",
				trainId: chosen.train.id,
				index: 2,
				departure: false,
			}),
		).toEqual({ ok: true });
		chosen.engine.advance(600);
		const lines = chosen.engine.drainLog();
		const [line] = reminders(lines);
		expect(reminders(lines)).toHaveLength(1);
		expect(line?.level).toBe("info");
		expect(body(line)).toMatch(/^REMINDER: 1A01 passed Barton /);
		expect(line?.screen).toBe(line?.text.replace(" REMINDER:", ":"));
		expect(chosen.engine.state.counters).toEqual(plain.engine.state.counters);
		expect(lines.length).toBe(plain.engine.drainLog().length + 1);
	});

	it("says when it was set", () => {
		const { engine, train } = started(through());
		engine.handle({
			type: "setActionReminder",
			trainId: train.id,
			index: 2,
			departure: false,
		});
		const set = engine.drainLog().find((l) => l.text.includes("Reminder set"));
		expect(set?.text).toBe(
			"06:00:30: 1A01 Reminder set at event '06:03 pass Barton'.",
		);
		expect(set?.screen).toBeUndefined();
	});

	it("is raised once, on the first line of its action", () => {
		const { engine, train } = started(through());
		engine.handle({
			type: "setActionReminder",
			trainId: train.id,
			index: 1,
			departure: false,
		});
		engine.advance(600);
		const lines = engine.drainLog();
		expect(reminders(lines).map(body)).toEqual([
			"REMINDER: 1A01 arrived at Ashfield on time",
		]);
		expect(lines.some((l) => l.text.includes("departed from Ashfield"))).toBe(
			true,
		);
		expect(train.actionReminders).toEqual([]);
	});

	it("is raised on the departure alone when that is what was chosen", () => {
		const { engine, train } = started(through());
		engine.handle({
			type: "setActionReminder",
			trainId: train.id,
			index: 1,
			departure: true,
		});
		engine.advance(600);
		const lines = engine.drainLog();
		expect(lines.some((l) => l.text.includes("'06:02 dep Ashfield'"))).toBe(
			true,
		);
		const raised = reminders(lines);
		expect(raised).toHaveLength(1);
		expect(raised[0]?.text).toContain("REMINDER: 1A01 departed from Ashfield");
	});

	it("is due at the departure when set after the train arrived", () => {
		const { engine, train } = started(through());
		while (train.working.at !== "Ashfield") engine.advance(1);
		engine.handle({
			type: "setActionReminder",
			trainId: train.id,
			index: 1,
			departure: false,
		});
		expect(train.actionReminders).toEqual([
			{ ref: "1A01", index: 1, departure: true },
		]);
		engine.advance(600);
		const raised = reminders(engine.drainLog());
		expect(raised).toHaveLength(1);
		expect(raised[0]?.text).toContain("departed from Ashfield");
	});

	it("has no departure to choose where the action has one time", () => {
		const { engine, train } = started(through());
		expect(
			engine.handle({
				type: "setActionReminder",
				trainId: train.id,
				index: 2,
				departure: true,
			}),
		).toMatchObject({ ok: false });
	});

	it("is raised for the exit and for a train that stays", () => {
		const exit = started(through());
		exit.engine.handle({
			type: "setActionReminder",
			trainId: exit.train.id,
			index: 3,
			departure: false,
		});
		exit.engine.advance(600);
		expect(body(reminders(exit.engine.drainLog())[0])).toMatch(
			/^REMINDER: 1A01 left railway at \(6, 0\) /,
		);

		const stays = started([
			enter,
			{ kind: "stop", location: "Ashfield", arrive: t("06:01") },
			{ kind: "finishRemainHere" },
		]);
		stays.engine.handle({
			type: "setActionReminder",
			trainId: stays.train.id,
			index: 2,
			departure: false,
		});
		stays.engine.advance(300);
		const lines = reminders(stays.engine.drainLog());
		expect(lines.map(body)).toEqual(["REMINDER: 1A01 terminated at Ashfield"]);
		expect(lines[0]?.screen).toMatch(
			/^06:\d\d:\d\d: 1A01 terminated at Ashfield$/,
		);
	});

	it("is never raised for an action the train went past", () => {
		const { engine, train } = started(through());
		engine.handle({
			type: "setActionReminder",
			trainId: train.id,
			index: 1,
			departure: false,
		});
		// why: skipping and a missed stop both leave the working past the action, which is all that matters here.
		train.working.index = 2;
		engine.advance(600);
		expect(reminders(engine.drainLog())).toEqual([]);
	});

	it("goes with the action when the train becomes a new service", () => {
		const engine = engineFor(
			twoStations(),
			timetable([
				service("1A01", [
					enter,
					{ kind: "stop", location: "Ashfield", arrive: t("06:01") },
					{ kind: "finishNewService", time: t("06:05"), nextRef: "1B01" },
				]),
				service(
					"1B01",
					[
						{ kind: "startNewService", time: t("06:05"), fromRef: "1A01" },
						{ kind: "finishRemainHere" },
					],
					{ train: undefined },
				),
			]),
		);
		engine.handle({ type: "run" });
		engine.advance(5);
		const train = defined(engine.state.trains[0]);
		engine.handle({
			type: "setActionReminder",
			trainId: train.id,
			index: 2,
			departure: false,
		});
		engine.advance(400);
		const lines = reminders(engine.drainLog());
		expect(lines.map(body)).toEqual([
			"REMINDER: 1A01 became new service 1B01 at Ashfield",
		]);
		expect(train.actionReminders).toEqual([]);
	});

	it("prunes unfired reminders when switching to a follow-on service early, even if the train later returns to that ref", () => {
		const engine = engineFor(
			twoStations(),
			timetable([
				service("1A01", [
					enter,
					{ kind: "stop", location: "Ashfield", arrive: t("06:01") },
					{ kind: "pass", time: t("06:05"), location: "Barton" },
					{ kind: "finishNewService", time: t("06:08"), nextRef: "1B01" },
				]),
				service(
					"1B01",
					[
						{ kind: "startNewService", time: t("06:08"), fromRef: "1A01" },
						{ kind: "stop", location: "Ashfield", arrive: t("06:09") },
						{ kind: "finishNewService", time: t("06:10"), nextRef: "1A01" },
					],
					{ train: undefined },
				),
			]),
		);
		engine.handle({ type: "run" });
		for (let i = 0; i < 200; i++) {
			engine.advance(1);
			if (engine.state.trains[0]?.working.at === "Ashfield") break;
		}
		const train = defined(engine.state.trains[0]);
		expect(train.working.at).toBe("Ashfield");
		expect(
			engine.handle({
				type: "setActionReminder",
				trainId: train.id,
				index: 2,
				departure: false,
			}),
		).toEqual({ ok: true });
		expect(train.actionReminders).toEqual([
			{ ref: "1A01", index: 2, departure: false },
		]);
		expect(
			engine.handle({ type: "becomeNewService", trainId: train.id }),
		).toEqual({ ok: true });
		expect(train.working.ref).toBe("1B01");
		expect(train.actionReminders).toEqual([]);
		engine.advance(1000);
		const lines = engine.drainLog();
		expect(lines.some((l) => l.text.includes("passed Barton"))).toBe(true);
		expect(reminders(lines)).toEqual([]);
	});

	it("prunes unfired reminders across shuttle repeats while still firing a reminder on the transition itself", () => {
		const engine = engineFor(
			twoStations(),
			timetable([
				service(
					"1A01",
					[
						{
							kind: "startNewShuttle",
							time: t("06:00"),
							rear: cell(0),
							front: cell(1),
							otherRef: "1A01",
						},
						{ kind: "stop", location: "Ashfield", arrive: t("06:01") },
						{ kind: "pass", time: t("06:03"), location: "Barton" },
						{
							kind: "changeMaxSpeed",
							time: t("06:04"),
							maxSpeedKmh: 80,
						},
						{
							kind: "finishShuttleRemainHere",
							time: t("06:05"),
							otherRef: "1A01",
						},
					],
					{ repeat: { intervalMinutes: 5, headcodeIncrement: 1, count: 1 } },
				),
			]),
		);
		engine.handle({ type: "run" });
		for (let i = 0; i < 200; i++) {
			engine.advance(1);
			if (engine.state.trains[0]?.working.at === "Ashfield") break;
		}
		const train = defined(engine.state.trains[0]);
		expect(
			engine.handle({
				type: "setActionReminder",
				trainId: train.id,
				index: 2,
				departure: false,
			}),
		).toEqual({ ok: true });
		expect(
			engine.handle({
				type: "setActionReminder",
				trainId: train.id,
				index: 4,
				departure: false,
			}),
		).toEqual({ ok: true });
		// why: skipping index 2 while dwelling leaves its reminder unfired until the shuttle transition runs.
		expect(
			engine.handle({ type: "skipActions", trainId: train.id, toIndex: 3 }),
		).toEqual({ ok: true });
		expect(train.actionReminders).toHaveLength(2);
		for (let i = 0; i < 300 && train.working.repeat === 0; i++) {
			engine.advance(1);
		}
		expect(train.working.repeat).toBe(1);
		expect(train.actionReminders).toEqual([]);
		engine.advance(600);
		const lines = engine.drainLog();
		expect(reminders(lines).map(body)).toEqual([
			"REMINDER: 1A01 became new service 1A02 at Ashfield",
		]);
		expect(lines.some((l) => l.text.includes("passed Barton"))).toBe(true);
	});

	it("belongs to this train, not to a later repeat of the service", () => {
		const engine = engineFor(
			twoStations(),
			timetable([
				service("1A01", through(), {
					repeat: { intervalMinutes: 10, headcodeIncrement: 1, count: 1 },
				}),
			]),
		);
		engine.handle({ type: "run" });
		engine.advance(30);
		const first = defined(engine.state.trains[0]);
		engine.handle({
			type: "setActionReminder",
			trainId: first.id,
			index: 2,
			departure: false,
		});
		engine.advance(1800);
		expect(reminders(engine.drainLog()).map(body)).toEqual([
			"REMINDER: 1A01 passed Barton on time",
		]);
	});
});

describe("setting a reminder", () => {
	const refusal = (
		actions: Action[],
		index: number,
		prepare: (e: ReturnType<typeof started>) => void = () => {},
	) => {
		const s = started(actions);
		prepare(s);
		return s.engine.handle({
			type: "setActionReminder",
			trainId: s.train.id,
			index,
			departure: false,
		});
	};

	it("is refused where the action already has a warning", () => {
		const result = refusal(through({ warning: true }), 1);
		expect(result).toMatchObject({ ok: false });
		expect(result.message).toContain("already a warning");
	});

	it("is refused for a join, and for an action that has happened", () => {
		const join: Action[] = [
			enter,
			{ kind: "finishJoin", time: t("06:05"), otherRef: "1B01" },
		];
		expect(refusal(join, 1).message).toContain("join");
		expect(refusal(through(), 0)).toMatchObject({ ok: false });
		expect(refusal(through(), 9)).toMatchObject({ ok: false });
	});

	it("is refused under signaller control, and for a train that is gone", () => {
		const taken = refusal(through(), 2, ({ engine, train }) => {
			engine.handle({ type: "takeControl", trainId: train.id });
		});
		expect(taken.message).toContain("Restore timetable control");
		const { engine } = started(through());
		expect(
			engine.handle({
				type: "setActionReminder",
				trainId: 99,
				index: 2,
				departure: false,
			}),
		).toEqual({ ok: false, message: "Train not found." });
	});

	it("works for a train that is moving", () => {
		const { engine, train } = started(through(), 20);
		expect(train.speed).toBeGreaterThan(0);
		expect(
			engine.handle({
				type: "setActionReminder",
				trainId: train.id,
				index: 2,
				departure: false,
			}),
		).toEqual({ ok: true });
	});

	it("keeps one reminder when set twice", () => {
		const { engine, train } = started(through());
		engine.handle({
			type: "setActionReminder",
			trainId: train.id,
			index: 2,
			departure: false,
		});
		const again = engine.handle({
			type: "setActionReminder",
			trainId: train.id,
			index: 2,
			departure: false,
		});
		expect(again).toMatchObject({ ok: true });
		expect(train.actionReminders).toHaveLength(1);
	});

	it("leaves the free-text note alone", () => {
		const { engine, train } = started(through());
		engine.handle({ type: "setReminder", trainId: train.id, reminder: "hold" });
		engine.handle({
			type: "setActionReminder",
			trainId: train.id,
			index: 2,
			departure: false,
		});
		expect(train.reminder).toBe("hold");
		expect(train.actionReminders).toHaveLength(1);
	});
});
