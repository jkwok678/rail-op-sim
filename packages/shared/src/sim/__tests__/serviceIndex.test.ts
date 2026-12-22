import { describe, expect, it } from "vitest";
import { indexServices } from "../serviceIndex";
import { cell, engineFor, line, service, t, timetable } from "./fixtures";

const start = (front: number, time: string) =>
	({
		kind: "startNew",
		time: t(time),
		rear: cell(front - 1),
		front: cell(front),
	}) as const;

describe("indexServices", () => {
	it("finds each service by its ref", () => {
		const [a, b] = [service("1A01", []), service("2B01", [])];
		const index = indexServices(timetable([a, b]));
		expect(index.get("1A01")).toBe(a);
		expect(index.get("2B01")).toBe(b);
		expect(index.get("9Z99")).toBeUndefined();
	});

	it("keeps the first of a repeated ref", () => {
		const first = service("1A01", [], { description: "first" });
		const second = service("1A01", [], { description: "second" });
		expect(indexServices(timetable([first, second])).get("1A01")).toBe(first);
	});
});

it("runs the first service when an imported timetable repeats a ref", () => {
	const engine = engineFor(
		line("X-------X"),
		timetable([
			service("1A01", [start(2, "06:00"), { kind: "finishRemainHere" }], {
				description: "first",
			}),
			service("1A01", [start(6, "06:00"), { kind: "finishRemainHere" }], {
				description: "second",
			}),
		]),
	);
	engine.handle({ type: "run" });
	engine.advance(1);
	expect(engine.state.trains.map((train) => train.description)).toEqual([
		"first",
	]);
});
