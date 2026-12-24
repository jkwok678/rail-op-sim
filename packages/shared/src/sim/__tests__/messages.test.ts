import { beforeEach, describe, expect, it, vi } from "vitest";
import { SIM_DT } from "../clock";
import { createEngine, type Engine } from "../engine";
import { PerformanceLog } from "../log";
import { announce } from "../messages";
import { parseEngineSnapshot } from "../snapshot";
import { engineFor, line, t, timetable } from "./fixtures";

/** why: nothing in the engine sends a message by itself with every setting off, so the tests send theirs from inside a step. */
const due = vi.hoisted(() => ({ at: Number.POSITIVE_INFINITY, texts: [""] }));
vi.mock("../crossings", async (original) => {
	const real = await original<typeof import("../crossings")>();
	return {
		...real,
		workCrossings: (...args: Parameters<typeof real.workCrossings>) => {
			real.workCrossings(...args);
			const [, state, log] = args;
			if (state.time < due.at) return;
			due.at = Number.POSITIVE_INFINITY;
			for (const text of due.texts) {
				announce({ state, log }, { level: "warning", text });
			}
		},
	};
});

const START = t("06:00");
const running = (): Engine => {
	const engine = engineFor(line("X--X"));
	engine.handle({ type: "run" });
	return engine;
};
const send = (after: number, ...texts: string[]) => {
	due.at = START + after - SIM_DT / 2;
	due.texts = texts;
};

beforeEach(() => {
	due.at = Number.POSITIVE_INFINITY;
});

describe("messages that stop the clock", () => {
	it("hold it on the step they came in, and let it run on once closed", () => {
		const engine = running();
		send(2, "Trouble");
		engine.advance(10);
		expect(engine.state.time).toBeCloseTo(START + 2);
		expect(engine.state.carry).toBe(0);
		engine.advance(10);
		expect(engine.state.time).toBeCloseTo(START + 2);
		expect(engine.view()).toMatchObject({
			run: "running",
			message: { id: 1, text: "Trouble" },
		});
		expect(engine.handle({ type: "acknowledge", id: 1 })).toEqual({ ok: true });
		expect(engine.view().message).toBeNull();
		engine.advance(1);
		expect(engine.state.time).toBeCloseTo(START + 3);
	});

	it("stop on the same step however the advance is split", () => {
		const ends = [[3], [1.95, 1.05]].map((parts) => {
			const engine = running();
			send(2, "Trouble");
			for (const seconds of parts) engine.advance(seconds);
			return engine.snapshot();
		});
		expect(ends[0]).toEqual(ends[1]);
	});

	it("show one after the other, and a second click does not close the next", () => {
		const engine = running();
		send(1, "First", "Second");
		engine.advance(5);
		expect(engine.view().message?.text).toBe("First");
		engine.handle({ type: "acknowledge", id: 1 });
		expect(engine.handle({ type: "acknowledge", id: 1 }).ok).toBe(false);
		expect(engine.view().message?.text).toBe("Second");
	});

	it("refuse every other command until closed", () => {
		const engine = running();
		send(1, "Trouble");
		engine.advance(5);
		const before = engine.snapshot();
		for (const cmd of [
			{ type: "pause" },
			{ type: "setSpeed", speed: 4 },
			{ type: "setAllAutoRoutes" },
		] as const) {
			expect(engine.handle(cmd)).toEqual({
				ok: false,
				message: "Close the message first.",
			});
		}
		expect(engine.snapshot()).toEqual(before);
	});

	it("are still there when a saved session is opened", () => {
		const map = line("X--X");
		const engine = createEngine({ map, timetable: timetable([]) });
		engine.handle({ type: "run" });
		send(1, "Trouble");
		engine.advance(5);
		const saved = JSON.parse(JSON.stringify(engine.snapshot()));
		const resumed = createEngine({
			map,
			timetable: timetable([]),
			snapshot: parseEngineSnapshot(saved),
		});
		expect(resumed.view().message).toEqual({ id: 1, text: "Trouble" });
	});

	it("may be worded differently in the log and on screen", () => {
		const engine = running();
		const log = new PerformanceLog(engine.state.counters);
		announce(
			{ state: engine.state, log },
			{ level: "info", text: "long", screen: "short", message: "box" },
		);
		expect(log.lines).toMatchObject([
			{ level: "info", text: "06:00:00: long", screen: "06:00:00: short" },
		]);
		expect(engine.state.messages[0]?.text).toBe("box");
	});
});

describe("the seed", () => {
	const build = (seed: number) =>
		createEngine({ map: line("X--X"), timetable: timetable([]), seed });

	it("sets the first random state, and nothing draws from it with everything off", () => {
		const engine = build(5);
		expect(engine.state.random).not.toEqual(build(6).state.random);
		engine.handle({ type: "run" });
		engine.advance(600);
		expect(engine.state.random).toEqual(build(5).state.random);
	});

	it("is ignored by a resumed session", () => {
		const snapshot = build(5).snapshot();
		const resumed = createEngine({
			map: line("X--X"),
			timetable: timetable([]),
			snapshot,
			seed: 6,
		});
		expect(resumed.state.random).toEqual(snapshot.state.random);
	});
});
