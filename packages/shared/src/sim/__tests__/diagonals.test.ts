import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import { Map_ } from "../../railway/map/map";
import type { Cell } from "../../railway/timetable/types";
import { buildGraph, diagonalKeysOf, nodeAt, nodeOf } from "../graph";
import type { RouteKind } from "../types";
import {
	addTrain,
	cell,
	crossedDiagonals,
	engineFor,
	nameCells,
	place,
	runFor,
	service,
	t,
	timetable,
} from "./fixtures";

type Engine = ReturnType<typeof engineFor>;

const RISING = { from: cell(2, 0), to: cell(6, 1) };
const FALLING = { from: cell(5, 0), to: cell(0, 1) };

const set = (
	engine: Engine,
	{ from, to }: { from: Cell; to: Cell },
	kind: RouteKind = "preferred",
) => engine.handle({ type: "setRoute", via: [], from, to, kind });

/**
 * One diagonal across another, meeting at the corner between (2,2) and (3,3).
 * The rising one has a signal right at the corner, so a train that runs past
 * it is on the corner at once.
 */
function diagonalCross(): Map_ {
	const map = new Map_();
	place(map, 0, 0, "buffer", "BUFFERLEFTDOWN");
	place(map, 1, 1, "straight", "STRAIGHTRIGHTUP");
	place(map, 2, 2, "signal", "SIGNALRIGHTUP");
	place(map, 3, 3, "straight", "STRAIGHTRIGHTUP");
	place(map, 4, 4, "straight", "STRAIGHTRIGHTUP");
	place(map, 5, 5, "buffer", "BUFFERRIGHTUP");
	place(map, 0, 5, "buffer", "BUFFERLEFTUP");
	for (const gx of [1, 2, 3, 4]) {
		place(map, gx, 5 - gx, "straight", "STRAIGHTLEFTUP");
	}
	place(map, 5, 0, "buffer", "BUFFERRIGHTDOWN");
	map.makeTrackList();
	return map;
}

describe("finding crossed diagonals", () => {
	const keysAt = (map: Map_, at: Cell) => {
		const graph = buildGraph(map);
		const id = defined(nodeAt(graph, at), "node");
		return nodeOf(graph, id).paths.flatMap((p) =>
			diagonalKeysOf(graph, { node: id, entry: p.entry, exit: p.exit }),
		);
	};

	it("gives both cells of a diagonal one key, and the one across it another", () => {
		const map = crossedDiagonals();
		const [rising] = keysAt(map, cell(3, 0));
		const [falling] = keysAt(map, cell(4, 0));
		expect(rising).toBeDefined();
		expect(falling).toBeDefined();
		expect(rising).not.toBe(falling);
		expect(keysAt(map, cell(4, 1))).toContain(rising);
		expect(keysAt(map, cell(3, 1))).toContain(falling);
		expect(keysAt(map, cell(2, 0))).toEqual([]);
	});

	it.each([
		["buffers", "buffer", "BUFFERLEFTUP", "BUFFERRIGHTDOWN"],
		["exits", "exit", "EXITLEFTUP", "EXITRIGHTDOWN"],
		["linked track", "linked", "LINKLEFTUP", "LINKRIGHTDOWN"],
	] as const)(
		"does not count %s whose open sides face each other over the corner",
		(_, kind, rightLower, leftUpper) => {
			const map = new Map_();
			place(map, 0, 0, "straight", "STRAIGHTRIGHTUP");
			place(map, 1, 1, "straight", "STRAIGHTRIGHTUP");
			place(map, 1, 0, kind, rightLower);
			place(map, 0, 1, kind, leftUpper);
			map.makeTrackList();
			expect(buildGraph(map).diagonals.every((key) => key === null)).toBe(true);
		},
	);
});

describe("routes over a crossed corner", () => {
	it("refuses a route across one already set, and says why", () => {
		for (const [first, second] of [
			[RISING, FALLING],
			[FALLING, RISING],
		] as const) {
			const engine = engineFor(crossedDiagonals());
			expect(set(engine, first)).toEqual({ ok: true });
			expect(set(engine, second)).toEqual({
				ok: false,
				message: "That route crosses track held by another route or a train.",
			});
			engine.handle({ type: "cancelRoute", at: first.from });
			expect(set(engine, second)).toEqual({ ok: true });
		}
	});

	it("refuses a route that would start beside the corner", () => {
		const engine = engineFor(crossedDiagonals());
		set(engine, RISING);
		expect(
			set(engine, { from: cell(4, 0), to: cell(0, 1) }, "unrestricted"),
		).toEqual({
			ok: false,
			message: "There is a route over the track that crosses there.",
		});
	});

	it("refuses a route while a train stands on the other diagonal", () => {
		const engine = engineFor(crossedDiagonals());
		addTrain(engine, cell(4, 0), cell(3, 1));
		expect(set(engine, RISING)).toEqual({
			ok: false,
			message: "That route crosses track held by another route or a train.",
		});
		expect(
			engine.handle({
				type: "checkRouteStart",
				at: cell(3, 0),
				kind: "unrestricted",
			}),
		).toEqual({
			ok: false,
			message: "There is a train on the track that crosses there.",
		});
	});

	it("lets two routes meet on the same diagonal", () => {
		const engine = engineFor(crossedDiagonals());
		expect(
			set(engine, { from: cell(0, 0), to: cell(3, 0) }, "unrestricted"),
		).toEqual({ ok: true });
		expect(
			set(engine, { from: cell(4, 1), to: cell(6, 1) }, "unrestricted"),
		).toEqual({ ok: true });
	});

	it("gives up a route when a train reaches the corner while it is setting", () => {
		const engine = engineFor(crossedDiagonals());
		engine.handle({ type: "run" });
		expect(set(engine, RISING)).toEqual({ ok: true });
		expect(engine.state.pending).not.toBeNull();
		addTrain(engine, cell(4, 0), cell(3, 1));
		engine.advance(1);
		expect(engine.state.pending).toBeNull();
		expect(engine.state.routes).toEqual([]);
	});

	it("leaves crossed corners out when setting every automatic route", () => {
		const engine = engineFor(crossedDiagonals());
		expect(engine.handle({ type: "setAllAutoRoutes" })).toEqual({
			ok: true,
			message: "Set 2 automatic routes.",
		});
		const starts = engine.state.routes.map(
			(r) => nodeOf(engine.graph, defined(r.segs[0], "start").node).cell,
		);
		expect(starts).toEqual([cell(0, 0), cell(6, 0)]);
	});
});

describe("trains at a crossed corner", () => {
	it("cancels a route when a train runs across it", () => {
		const engine = engineFor(crossedDiagonals());
		set(engine, RISING);
		const { id: trainId } = addTrain(engine, cell(6, 0), cell(5, 0));
		engine.handle({ type: "run" });
		engine.advance(60);
		expect(engine.state.routes).toHaveLength(1);
		engine.handle({ type: "takeControl", trainId });
		expect(engine.handle({ type: "passRed", trainId })).toEqual({ ok: true });
		engine.advance(60);
		expect(engine.state.routes).toEqual([]);
		expect(engine.drainLog().map((l) => l.text)).toContainEqual(
			expect.stringContaining("ran onto track that crosses a route"),
		);
	});

	it("does not stop a train short of a corner another train holds, so they crash", () => {
		const engine = engineFor(crossedDiagonals());
		const standing = addTrain(engine, cell(4, 0), cell(3, 1));
		standing.status = "dwelling";
		const train = addTrain(engine, cell(1, 0), cell(2, 0));
		engine.handle({ type: "run" });
		runFor(engine, 60);
		expect([train.status, standing.status]).toEqual(["crashed", "crashed"]);
		expect(engine.state.counters).toMatchObject({ spads: 0, crashedTrains: 2 });
	});

	it("crashes both trains on a diagonal when a third runs across it", () => {
		const engine = engineFor(crossedDiagonals());
		const clearing = addTrain(engine, cell(3, 1), cell(2, 1));
		const following = addTrain(engine, cell(5, 0), cell(4, 0));
		clearing.status = "dwelling";
		following.status = "dwelling";
		const train = addTrain(engine, cell(1, 0), cell(2, 0));
		engine.handle({ type: "run" });
		runFor(engine, 60);
		expect([train.status, clearing.status, following.status]).toEqual([
			"crashed",
			"crashed",
			"crashed",
		]);
		expect(engine.state.counters.crashedTrains).toBe(3);
	});

	it("crashes a train that runs past a red signal onto a held corner", () => {
		const engine = engineFor(diagonalCross());
		const standing = addTrain(engine, cell(3, 2), cell(2, 3));
		standing.status = "dwelling";
		const train = addTrain(engine, cell(0, 0), cell(1, 1), {
			startSpeedKmh: 120,
		});
		engine.handle({ type: "run" });
		runFor(engine, 5);
		expect(engine.state.counters).toMatchObject({ spads: 1, crashedTrains: 2 });
		expect([train.status, standing.status]).toEqual(["crashed", "crashed"]);
	});

	it("holds a service whose start a route crosses", () => {
		const engine = engineFor(
			crossedDiagonals(),
			timetable([
				service("1A01", [
					{
						kind: "startNew",
						time: t("06:00"),
						rear: cell(4, 0),
						front: cell(3, 1),
					},
					{ kind: "finishExit", time: t("06:05"), exits: [cell(0, 1)] },
				]),
			]),
		);
		set(engine, RISING);
		engine.handle({ type: "run" });
		engine.advance(5);
		expect(engine.state.trains).toEqual([]);
		engine.handle({ type: "cancelRoute", at: RISING.from });
		engine.advance(5);
		expect(engine.state.trains).toHaveLength(1);
	});
});

describe("calling on over a crossed corner", () => {
	/** 1A01 stands in Bay, past the corner; 2B02 waits at the signal before it. */
	const waiting = () => {
		const map = crossedDiagonals({ bay: true });
		nameCells(map, [5, 6, 7], "Bay", 1);
		const engine = engineFor(
			map,
			timetable([
				service("1A01", [
					{
						kind: "startNew",
						time: t("06:00"),
						rear: cell(6, 1),
						front: cell(7, 1),
					},
					{ kind: "stop", arrive: t("06:00"), location: "Bay" },
					{ kind: "finishRemainHere" },
				]),
				service("2B02", [
					{
						kind: "startNew",
						time: t("06:00"),
						rear: cell(0, 0),
						front: cell(1, 0),
					},
					{ kind: "stop", arrive: t("06:05"), location: "Bay" },
					{ kind: "finishRemainHere" },
				]),
			]),
		);
		engine.handle({ type: "run" });
		engine.advance(60);
		return engine;
	};

	it("is offered only while nothing holds the other diagonal", () => {
		const engine = waiting();
		const allowed = () =>
			engine.view().trains.some((train) => train.callingOnAllowed);
		expect(allowed()).toBe(true);

		set(engine, FALLING);
		engine.advance(5);
		expect(allowed()).toBe(false);

		engine.handle({ type: "cancelRoute", at: FALLING.from });
		expect(allowed()).toBe(true);
	});
});
