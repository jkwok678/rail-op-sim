import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { numRuns } from "../../testing";
import { buildGraph, occKeyOf, type Seg } from "../graph";
import { crossesDiagonal, fouledKey, hold, sharesRail } from "../occupancy";
import { crossedDiagonals, crossingLines } from "./fixtures";

describe.each([
	["crossed diagonals", crossedDiagonals()],
	["a flyover", crossingLines({ flyover: true })],
	["a crossover on the level", crossingLines()],
])("looking at segments one by one on %s", (_, map) => {
	const graph = buildGraph(map);
	const segs = graph.nodes.flatMap((node) =>
		node.paths.map(({ entry, exit }): Seg => ({ node: node.id, entry, exit })),
	);

	it("agrees with looking them up by key", () => {
		fc.assert(
			fc.property(
				fc.subarray(segs, { maxLength: 6 }),
				fc.constantFrom(...segs),
				(others, seg) => {
					const held = new Map<number, Seg>();
					for (const other of others) hold(graph, held, other, other);
					expect({
						shares: sharesRail(graph, others, seg),
						crosses: crossesDiagonal(graph, others, seg),
					}).toEqual({
						shares: held.has(occKeyOf(graph, seg)),
						crosses: fouledKey(graph, held, seg) !== undefined,
					});
				},
			),
			{ numRuns: numRuns(500) },
		);
	});
});
