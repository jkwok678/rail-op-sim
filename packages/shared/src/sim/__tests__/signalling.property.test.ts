import fc from "fast-check";
import { expect, it } from "vitest";
import { numRuns } from "../../testing";
import { createEngine } from "../engine";
import { computeAspects } from "../signalling";
import type { Departure, Route } from "../types";
import { cell, line, timetable } from "./fixtures";
import { referenceAspects } from "./referenceAspects";

/** Seven signals at the even cells from 2, the third and sixth on the ground, with a crossing between the fourth and the fifth. */
const LINE = "X->->-s->L>-s->-X";
/** The exit at the right-hand end, past the last signal. */
const EXIT = LINE.length - 1;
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

it("matches the reference for any routes, trains, barriers and failed signals", () => {
	const { graph, state } = signalledLine();
	const departed = (since: number): Departure => {
		const first = state.time - since;
		return { exit: EXIT, clearsAt: [first, first + 30, first + 60] };
	};
	const caseArb = fc.record({
		// why: shuffled, because the order routes were set in decides how many passes the aspects need.
		routes: fc
			.array(fc.boolean(), {
				minLength: SECTIONS.length,
				maxLength: SECTIONS.length,
			})
			.chain((joins) => fc.shuffledSubarray(join(state.routes, joins))),
		kinds: fc.array(fc.constantFrom("auto" as const, "preferred" as const), {
			minLength: SECTIONS.length,
			maxLength: SECTIONS.length,
		}),
		/** Seconds since the train that last left was due to clear the first signal outside. */
		sinceLeft: fc.option(fc.integer({ min: -30, max: 90 })),
		barriers: fc.constantFrom("up", "lowering", "down", "raising"),
		failed: fc.subarray(SECTIONS.map(([from = 0]) => from)),
		trains: fc.uniqueArray(fc.nat({ max: LINE.length - 1 }), { maxLength: 2 }),
	});
	fc.assert(
		fc.property(caseArb, (c) => {
			const { routes, kinds, sinceLeft, barriers, failed, trains } = c;
			const given = {
				...state,
				routes: routes.map((r, i) => ({ ...r, kind: kinds[i] ?? r.kind })),
				departures: sinceLeft === null ? [] : [departed(sinceLeft)],
				crossings: state.crossings.map((lc) => ({ ...lc, barriers })),
				failures: failed.map((node) => ({
					node,
					failedAt: state.time,
					repairAt: state.time + 600,
				})),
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
