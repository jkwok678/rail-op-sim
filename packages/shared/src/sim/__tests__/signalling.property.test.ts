import fc from "fast-check";
import { expect, it } from "vitest";
import { numRuns } from "../../testing";
import { changeCheck } from "../../util/change-check";
import { createEngine } from "../engine";
import { holderOf, trainKeys } from "../occupancy";
import { aspectInputs, computeAspects } from "../signalling";
import type { Departure, Route, SimState } from "../types";
import { addTrain, cell, line, timetable } from "./fixtures";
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

it("has an input that changes whenever an aspect does", () => {
	const engine = signalledLine();
	const { graph, state } = engine;
	const train = addTrain(engine, cell(0), cell(1));
	const whole = [...state.routes];
	const cells = whole.flatMap((route) => route.segs);
	const signals = SECTIONS.map(([from = 0]) => from);

	const parts: Record<string, fc.Arbitrary<Partial<SimState>>> = {
		trains: fc
			.subarray(cells, { maxLength: 2 })
			.map((segs) => ({ trains: segs.map((s) => ({ ...train, segs: [s] })) })),
		// why: each route keeps its id and loses cells from its ends, as in play.
		routes: fc
			.array(
				fc.record({ gone: fc.boolean(), cut: fc.nat(2), rear: fc.nat(2) }),
				{
					minLength: whole.length,
					maxLength: whole.length,
				},
			)
			.map((cuts) => ({
				routes: whole.flatMap((r, i) => {
					const { gone = false, cut = 0, rear = 0 } = cuts[i] ?? {};
					const segs = r.segs.slice(rear, r.segs.length - cut);
					return gone || segs.length === 0 ? [] : [{ ...r, segs }];
				}),
			})),
		kinds: fc
			.constantFrom("auto" as const, "preferred" as const)
			.map((kind) => ({ routes: whole.map((r) => ({ ...r, kind })) })),
		crossings: fc
			.constantFrom("up", "lowering", "down", "raising")
			.map((barriers) => ({
				crossings: state.crossings.map((lc) => ({ ...lc, barriers })),
			})),
		failures: fc.subarray(signals).map((nodes) => ({
			failures: nodes.map((node) => ({ node, failedAt: 0, repairAt: 1e9 })),
		})),
		departures: fc
			.option(fc.integer({ min: -30, max: 90 }), { nil: undefined })
			.map((since) => {
				if (since === undefined) return { departures: [] };
				const first = state.time - since;
				const clearsAt: Departure["clearsAt"] = [first, first + 30, first + 60];
				return { departures: [{ exit: EXIT, clearsAt }] };
			}),
		time: fc.nat(120).map((later) => ({ time: state.time + later })),
	};

	const aspectsOf = (given: SimState) => {
		const occupied = trainKeys(graph, given.trains);
		return referenceAspects(graph, given, (route, i) => {
			const seg = route.segs[i];
			return seg !== undefined && holderOf(graph, occupied, seg) !== undefined;
		});
	};
	const down: SimState = {
		...state,
		trains: [],
		crossings: state.crossings.map((lc) => ({ ...lc, barriers: "down" })),
	};
	const start = fc
		.tuple(...Object.values(parts))
		.map((all): SimState => Object.assign({}, down, ...all));
	const swap = fc
		.oneof(...Object.values(parts))
		.map((part) => (): Partial<SimState> => part);
	// why: one end of one route, because cutting them all at once never leaves the other end to tell.
	const cutOne = fc
		.record({ at: fc.nat(whole.length - 1), rear: fc.boolean() })
		.map(
			({ at, rear }) =>
				({ routes }: SimState): Partial<SimState> => ({
					routes: routes.map((r, i) =>
						i === at && r.segs.length > 1
							? { ...r, segs: rear ? r.segs.slice(1) : r.segs.slice(0, -1) }
							: r,
					),
				}),
		);
	const change = fc.oneof(swap, cutOne);
	fc.assert(
		fc.property(start, change, (before, changesTo) => {
			const after = { ...before, ...changesTo(before) };
			const changed = changeCheck();
			changed(aspectInputs(before));
			if (changed(aspectInputs(after))) return;
			expect(aspectsOf(after)).toEqual(aspectsOf(before));
		}),
		{ numRuns: numRuns(2000) },
	);
});

it("tells failed track from a train that has just left", () => {
	const { state } = signalledLine();
	const failed = [EXIT, 0].map((node) => ({
		node,
		failedAt: 0,
		repairAt: 1e9,
	}));
	const waiting = { exit: EXIT, clearsAt: [1e9, 1e9, 1e9] } satisfies Departure;
	const changed = changeCheck();
	changed(aspectInputs({ ...state, failures: failed, departures: [] }));
	expect(
		changed(aspectInputs({ ...state, failures: [], departures: [waiting] })),
	).toBe(true);
});
