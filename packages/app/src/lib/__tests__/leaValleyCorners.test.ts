import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
	createEngine,
	deserializeMap,
	type Engine,
	Map as Map_,
	parseSerializedMap,
} from "@rail-op-sim/shared";
import { expect, it } from "vitest";
import { parse } from "yaml";
import { defined } from "./test-helpers";

const LINKS = 9;
const railway: unknown = parse(
	readFileSync(
		fileURLToPath(
			new URL(
				"../../../../../test-data/Lea Valley.railway.yaml",
				import.meta.url,
			),
		),
		"utf8",
	),
);

function leaValley(): Engine {
	const map = new Map_();
	deserializeMap(parseSerializedMap(railway), map);
	return createEngine({
		map,
		timetable: { version: 1, startTime: 0, services: [] },
	});
}

/** Back along the track from a corner to the first cell a route may start on. */
function plainTrackBefore({ graph }: Engine, node: number, link: number) {
	let [at, exit] = [node, link];
	for (;;) {
		const { kind, cell, paths } = defined(graph.nodes[at], "node");
		if (kind !== "switch") return cell;
		const { entry } = defined(
			paths.find((p) => p.exit === exit),
			"path",
		);
		const step = defined(graph.next[at * LINKS + entry], "step");
		[at, exit] = [step.node, step.entry];
	}
}

/** The two ends of each diagonal, by the key it is held under. */
function diagonals(engine: Engine) {
	const ends = new Map<
		number,
		{ corner: { gx: number; gy: number }; plain: { gx: number; gy: number } }[]
	>();
	engine.graph.diagonals.forEach((key, slot) => {
		if (key === null) return;
		const [node, link] = [Math.floor(slot / LINKS), slot % LINKS];
		const { cell } = defined(engine.graph.nodes[node], "node");
		const end = { corner: cell, plain: plainTrackBefore(engine, node, link) };
		ends.set(key, [...(ends.get(key) ?? []), end]);
	});
	return ends;
}

// Three scissors crossovers. Both routes over each could be set at once
// before the engine knew that their diagonals cross.
it("never lets two routes cross at a corner on Lea Valley", () => {
	const found = diagonals(leaValley());
	expect(found.size).toBe(6);
	for (const key of found.keys()) {
		const engine = leaValley();
		const setOver = (k: number) => {
			const [a, b] = defined(found.get(k), "diagonal");
			const ends = [defined(a, "end"), defined(b, "end")] as const;
			const same = (p: (typeof ends)[number]) =>
				p.corner.gx === p.plain.gx && p.corner.gy === p.plain.gy;
			return engine.handle({
				type: "setRoute",
				kind: "unrestricted",
				from: ends[0].plain,
				to: ends[1].plain,
				via: ends.filter((e) => !same(e)).map((e) => e.corner),
			});
		};
		expect(setOver(key)).toEqual({ ok: true });
		expect(setOver(key ^ 1)).toMatchObject({
			ok: false,
			message: expect.stringContaining("crosses"),
		});
	}
});
