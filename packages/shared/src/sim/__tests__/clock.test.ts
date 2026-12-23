import { describe, expect, it } from "vitest";
import { isSpeed, stepSpeed } from "../clock";
import { engineFor, line } from "./fixtures";

describe("isSpeed", () => {
	it("accepts only the offered clock speeds", () => {
		expect(isSpeed(1)).toBe(true);
		expect(isSpeed(0.25)).toBe(true);
		expect(isSpeed(0.125)).toBe(true);
		expect(isSpeed(0.0625)).toBe(true);
		expect(isSpeed(3)).toBe(false);
	});
});

describe("stepSpeed", () => {
	it("steps through the speeds and stops at the ends", () => {
		expect(stepSpeed(1, 1)).toBe(2);
		expect(stepSpeed(1, -1)).toBe(0.5);
		expect(stepSpeed(16, 1)).toBe(16);
		expect(stepSpeed(0.25, -1)).toBe(0.125);
		expect(stepSpeed(0.125, -1)).toBe(0.0625);
		expect(stepSpeed(0.0625, -1)).toBe(0.0625);
	});
});

describe("engine clock", () => {
	it("holds the clock in prestart and runs it once started", () => {
		const engine = engineFor(line("X--X"));
		const start = engine.state.time;
		engine.advance(10);
		expect(engine.state.time).toBe(start);
		expect(engine.handle({ type: "run" })).toEqual({ ok: true });
		engine.advance(10);
		expect(engine.state.time).toBeCloseTo(start + 10, 6);
	});

	it("pauses and refuses to pause twice", () => {
		const engine = engineFor(line("X--X"));
		expect(engine.handle({ type: "pause" }).ok).toBe(false);
		engine.handle({ type: "run" });
		expect(engine.handle({ type: "pause" })).toEqual({ ok: true });
		const at = engine.state.time;
		engine.advance(5);
		expect(engine.state.time).toBe(at);
		expect(engine.state.run).toBe("paused");
	});

	it("accepts only the listed speeds", () => {
		const engine = engineFor(line("X--X"));
		expect(engine.handle({ type: "setSpeed", speed: 4 }).ok).toBe(true);
		expect(engine.handle({ type: "setSpeed", speed: 3 }).ok).toBe(false);
		expect(engine.state.speed).toBe(4);
	});

	it("logs each speed change with RailOS wording and skips unchanged speeds", () => {
		const engine = engineFor(line("X--X"));
		const cases: [number, string][] = [
			[0.0625, "Timetable clock speed changed to one sixteenth normal"],
			[0.125, "Timetable clock speed changed to one eighth normal"],
			[0.25, "Timetable clock speed changed to quarter normal"],
			[0.5, "Timetable clock speed changed to half normal"],
			[1, "Timetable clock speed changed to normal"],
			[2, "Timetable clock speed changed to twice normal"],
			[4, "Timetable clock speed changed to four times normal"],
			[8, "Timetable clock speed changed to eight times normal"],
			[16, "Timetable clock speed changed to sixteen times normal"],
		];
		for (const [speed, text] of cases) {
			expect(engine.handle({ type: "setSpeed", speed })).toEqual({ ok: true });
			const lines = engine.drainLog();
			expect(lines).toHaveLength(1);
			expect(lines[0]?.level).toBe("info");
			expect(lines[0]?.text).toBe(`06:00:00: ${text}`);
		}
		expect(engine.handle({ type: "setSpeed", speed: 16 })).toEqual({
			ok: true,
		});
		expect(engine.drainLog()).toEqual([]);
	});
});
