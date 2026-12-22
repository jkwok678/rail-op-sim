import fc from "fast-check";
import { expect, it } from "vitest";
import { numRuns } from "../../testing";
import { createEngine } from "../engine";
import { computeAspects } from "../signalling";
import type { Route } from "../types";
import { cell, line, timetable } from "./fixtures";
import { referenceAspects } from "./referenceAspects";

/** Seven signals at the even cells from 2, with a crossing between the fourth and the fifth. */
const LINE = "X->->->->L>->->-X";
const SECTIONS = [2, 4, 6, 8, 10, 12, 14].map((from) => [from, from + 2]);

/** A line with a route set through every section, one route per signal. */
function signalledLine() {
	const engine = createEngine({ map: line(LINE), timetable: timetable([]) });
	for (const [from = 0, to = 0] of SECTIONS) {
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
}

/** Joins a route to the one behind it where asked, so some routes run through signals. */
function join(routes: readonly Route[], joins: readonly boolean[]): Route[] {
	const joined: Route[] = [];
	for (const [i, route] of routes.entries()) {
		const behind = joined.at(-1);
		if (behind && joins[i]) {
			joined.splice(-1, 1, {
				...behind,
				segs: [...behind.segs, ...route.segs],
			});
		} else joined.push(route);
	}
	return joined;
}

it("matches the reference for any routes, trains and barriers", () => {
	const { graph, state } = signalledLine();
	const caseArb = fc.record({
		// why: shuffled, because the order routes were set in decides how many passes the aspects need.
		routes: fc
			.array(fc.boolean(), {
				minLength: SECTIONS.length,
				maxLength: SECTIONS.length,
			})
			.chain((joins) => fc.shuffledSubarray(join(state.routes, joins))),
		barriers: fc.constantFrom("up", "lowering", "down", "raising"),
		trains: fc.uniqueArray(fc.nat({ max: LINE.length - 1 }), { maxLength: 2 }),
	});
	fc.assert(
		fc.property(caseArb, ({ routes, barriers, trains }) => {
			const given = {
				...state,
				routes,
				crossings: state.crossings.map((c) => ({ ...c, barriers })),
			};
			const isOccupied = (route: Route, i: number) =>
				trains.includes(route.segs[i]?.node ?? -1);
			expect(computeAspects(graph, given, isOccupied)).toEqual(
				referenceAspects(graph, given, isOccupied),
			);
		}),
		{ numRuns: numRuns(300) },
	);
});
