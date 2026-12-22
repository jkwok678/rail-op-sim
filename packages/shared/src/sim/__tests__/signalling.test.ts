import { describe, expect, it } from "vitest";
import { cell, engineFor, line } from "./fixtures";

/** Signals for rightward running at 2, 4, 6 and 8, exit at 10. */
const fourSignals = () => line("X->->->->-X");

const aspectAt = (engine: ReturnType<typeof engineFor>, gx: number) =>
	engine.view().signals.find((s) => s.gx === gx)?.aspect;

describe("signal aspects", () => {
	it("keeps a signal red with no route from it", () => {
		const engine = engineFor(fourSignals());
		expect(aspectAt(engine, 2)).toBe(0);
	});

	it("clears to yellow towards a red signal", () => {
		const engine = engineFor(fourSignals());
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(2),
			to: cell(4),
			kind: "preferred",
		});
		expect(aspectAt(engine, 2)).toBe(1);
	});

	it("steps up through double yellow to green behind clear routes", () => {
		const engine = engineFor(fourSignals());
		for (const [from, to] of [
			[2, 4],
			[4, 6],
			[6, 8],
		] as const) {
			engine.handle({
				type: "setRoute",
				via: [],
				from: cell(from),
				to: cell(to),
				kind: "auto",
			});
		}
		expect([2, 4, 6, 8].map((gx) => aspectAt(engine, gx))).toEqual([
			3, 2, 1, 0,
		]);
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(8),
			to: cell(10),
			kind: "auto",
		});
		expect([2, 4, 6, 8].map((gx) => aspectAt(engine, gx))).toEqual([
			3, 3, 3, 3,
		]);
	});

	it("settles a chain of more signals than there are aspects, set far from the end first", () => {
		const signals = [2, 4, 6, 8, 10, 12];
		const engine = engineFor(line("X->->->->->->-X"));
		const set = (from: number, to: number) =>
			engine.handle({
				type: "setRoute",
				via: [],
				from: cell(from),
				to: cell(to),
				kind: "auto",
			});
		signals.slice(0, -1).forEach((gx, i) => {
			expect(set(gx, signals[i + 1] ?? 0)).toEqual({ ok: true });
		});
		expect(signals.map((gx) => aspectAt(engine, gx))).toEqual([
			3, 3, 3, 2, 1, 0,
		]);
		expect(set(12, 14)).toEqual({ ok: true });
		expect(signals.map((gx) => aspectAt(engine, gx))).toEqual([
			3, 3, 3, 3, 3, 3,
		]);
	});

	it("shows buffers as a red signal ahead", () => {
		const engine = engineFor(line("X->-]"));
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(2),
			to: cell(4),
			kind: "preferred",
		});
		expect(aspectAt(engine, 2)).toBe(1);
	});

	it("keeps a signal red at the plain end of an unrestricted route", () => {
		const engine = engineFor(line("X->---->-X"));
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(1),
			to: cell(4),
			kind: "unrestricted",
		});
		expect(aspectAt(engine, 2)).toBe(0);
	});
});

describe("ground signals", () => {
	const setAll = (tokens: string, sections: readonly [number, number][]) => {
		const engine = engineFor(line(tokens));
		for (const [from, to] of sections) {
			const result = engine.handle({
				type: "setRoute",
				via: [],
				from: cell(from),
				to: cell(to),
				kind: "preferred",
			});
			expect(result).toEqual({ ok: true });
		}
		return engine;
	};

	it.each([
		["a red one like any other red", "X->-s->-X", [[2, 4]], [1, 0, 0]],
		[
			"a clear one as no step up",
			"X->-s->-X",
			[
				[2, 4],
				[4, 6],
			],
			[1, 1, 0],
		],
		[
			"a clear main signal as a step up",
			"X->->->-X",
			[
				[2, 4],
				[4, 6],
			],
			[2, 1, 0],
		],
	] as const)("count %s", (_name, tokens, sections, aspects) => {
		const engine = setAll(
			tokens,
			sections.map(([from, to]) => [from, to]),
		);
		expect([2, 4, 6].map((gx) => aspectAt(engine, gx))).toEqual(aspects);
	});

	it("pass the aspect on along one route through several of them", () => {
		const engine = setAll("X->-s-s->->-X", [[2, 10]]);
		expect([2, 4, 6, 8, 10].map((gx) => aspectAt(engine, gx))).toEqual([
			2, 2, 2, 1, 0,
		]);
	});

	it("settle on a long chain, however far from the end the first route was set", () => {
		const engine = setAll("X->-s-s-s-s-s->->-X", [
			[2, 4],
			[4, 6],
			[6, 8],
			[8, 10],
			[10, 12],
			[12, 14],
			[14, 16],
			[16, 18],
		]);
		expect(
			[2, 4, 6, 8, 10, 12, 14, 16].map((gx) => aspectAt(engine, gx)),
		).toEqual([3, 3, 3, 3, 3, 3, 3, 3]);
	});
});

describe("aspects on a route through signals", () => {
	it("clears each signal it passes in sequence behind a red end signal", () => {
		const engine = engineFor(fourSignals());
		const result = engine.handle({
			type: "setRoute",
			via: [],
			from: cell(2),
			to: cell(6),
			kind: "preferred",
		});
		expect(result).toEqual({ ok: true });
		expect([2, 4, 6].map((gx) => aspectAt(engine, gx))).toEqual([2, 1, 0]);
	});
});
