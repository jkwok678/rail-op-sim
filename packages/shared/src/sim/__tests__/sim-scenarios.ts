import fc from "fast-check";
import type { Map_ } from "../../railway/map/map";
import type { Action, Cell, Service } from "../../railway/timetable/types";
import { SIM_DT } from "../clock";
import { createEngine, type Engine } from "../engine";
import {
	buildGraph,
	diagonalKeysOf,
	isFacingSignal,
	nodeAt,
	nodeOf,
	type RailGraph,
	type Seg,
	segLength,
	stepFrom,
} from "../graph";
import {
	holderOf,
	liesAgainst,
	nextSeg,
	sameSeg,
	trainKeys,
} from "../occupancy";
import { isWrecked, startPosition, trainFromSpec } from "../trains";
import type { RouteKind, SimCommand, SimState, Train } from "../types";
import {
	crossedDiagonals,
	crossingLines,
	crossoverPoints,
	line,
	linkedLine,
	needsLock,
	passingLoop,
	service,
	signalledLoop,
	TRAIN,
	t,
	timetable,
} from "./fixtures";
import {
	checkInvariants,
	crossingIndexAt,
	failedSince,
	type InvariantOptions,
} from "./invariants";

export interface Fixture {
	name: string;
	make: () => Map_;
}

/** why: phase one fuzzes commands over hand-built railways; generated railways come later. */
export const FIXTURES: Fixture[] = [
	{ name: "two-way line", make: () => line("X->-P-<-X") },
	{ name: "signals in a row", make: () => line("X>->->-<-<-<-X") },
	{ name: "signals side by side", make: () => line("X>>->-<<->-<>-X") },
	{ name: "ground signals", make: () => line("X>-s->s-s->-X") },
	{ name: "level crossing", make: () => line("X->-<L>-<-X") },
	{ name: "terminus", make: () => line("X->--<-P]") },
	{ name: "passing loop", make: passingLoop },
	{ name: "signalled loop", make: signalledLoop },
	{ name: "linked line", make: linkedLine },
	{ name: "crossover", make: () => crossingLines() },
	{ name: "crossover points", make: crossoverPoints },
	{ name: "crossed diagonals", make: crossedDiagonals },
	{ name: "flyover", make: () => crossingLines({ flyover: true }) },
];

const SIGNAL_ROWS = FIXTURES.filter((f) => f.name.startsWith("signals"));
/** why: railways with points, or with several signals along a route. */
const CAN_FAIL = [
	...FIXTURES.filter((f) =>
		[
			"passing loop",
			"signalled loop",
			"crossover points",
			"ground signals",
		].includes(f.name),
	),
	...SIGNAL_ROWS,
];

interface Entry {
	rear: Cell;
	front: Cell;
}

interface MapInfo {
	cells: Cell[];
	/** why: signals, exits and buffers, where a preferred or automatic route can start or end. */
	endpoints: Cell[];
	/** why: points and signals, so `togglePoints` and `callOn` mostly name something they can act on. */
	switches: Cell[];
	/** why: level crossings, so `toggleCrossing` mostly names one and play reaches hand-lowered crossings. */
	crossings: Cell[];
	signals: Cell[];
	entries: Entry[];
	exits: Cell[];
	placements: Entry[];
}

function mapInfo(map: Map_): MapInfo {
	const graph = buildGraph(map);
	const info: MapInfo = {
		cells: [],
		endpoints: [],
		switches: [],
		crossings: [],
		signals: [],
		entries: [],
		exits: [],
		placements: [],
	};
	for (const node of graph.nodes) {
		info.cells.push(node.cell);
		if (node.signalExit !== null || node.deadEnd !== null) {
			info.endpoints.push(node.cell);
		}
		if (node.kind === "switch") info.switches.push(node.cell);
		if (node.crossing !== null) info.crossings.push(node.cell);
		if (node.signalExit !== null) info.signals.push(node.cell);
		for (const path of node.paths) {
			const step = stepFrom(graph, node.id, path.exit);
			if (step) {
				info.placements.push({
					rear: node.cell,
					front: nodeOf(graph, step.node).cell,
				});
			}
		}
		if (node.kind !== "exit" || node.deadEnd === null) continue;
		info.exits.push(node.cell);
		const inward = stepFrom(graph, node.id, 8 - node.deadEnd);
		if (inward) {
			info.entries.push({
				rear: node.cell,
				front: nodeOf(graph, inward.node).cell,
			});
		}
	}
	return info;
}

export type Op =
	| { op: "run" }
	| { op: "pause" }
	| { op: "setSpeed"; speed: number }
	| { op: "checkRouteStart"; at: Cell; kind: RouteKind }
	| { op: "setRoute"; from: Cell; to: Cell; kind: RouteKind; via: Cell[] }
	| { op: "setAllAutoRoutes" }
	| { op: "callOn"; at: Cell }
	| {
			op: "cancelInRoute";
			route: number;
			index: number;
			nearSignal: boolean;
			lock: boolean;
	  }
	| { op: "cancelRoute"; at: Cell; lock: boolean }
	| { op: "lockAhead"; pick: number; to: Cell; kind: RouteKind }
	| { op: "togglePoints"; at: Cell }
	| { op: "toggleCrossing"; at: Cell }
	| { op: "advance"; steps: number }
	| { op: "train"; command: TrainOp; pick: number };

const SAFE_TRAIN_OPS = [
	"takeControl",
	"restoreTimetable",
	"stop",
	"moveForwards",
	"stepForward",
] as const;

/** why: these let the signaller drive past a red, turn a train to face an unsignalled crossing, or rewrite a working, so they may cause SPADs and crashes. */
const UNSAFE_TRAIN_OPS = [
	"passRed",
	"changeDirection",
	"removeTrain",
	"signallerJoin",
	"becomeNewService",
	"skipActions",
] as const;

type TrainOp =
	| (typeof SAFE_TRAIN_OPS)[number]
	| (typeof UNSAFE_TRAIN_OPS)[number];

const KINDS = ["auto", "preferred", "unrestricted"] as const;

function cellArb(info: MapInfo): fc.Arbitrary<Cell> {
	return fc.oneof(
		{ weight: 4, arbitrary: fc.constantFrom(...info.endpoints) },
		{ weight: 2, arbitrary: fc.constantFrom(...info.cells) },
		{
			weight: 1,
			arbitrary: fc.record({
				gx: fc.integer({ min: -1, max: 10 }),
				gy: fc.integer({ min: -1, max: 4 }),
			}),
		},
	);
}

/** why: mostly the cells a command is meant for, with the odd other cell so its refusals run too. */
function biasedTo(cells: readonly Cell[], fallback: fc.Arbitrary<Cell>) {
	if (cells.length === 0) return fallback;
	return fc.oneof(
		{ weight: 6, arbitrary: fc.constantFrom(...cells) },
		{ weight: 1, arbitrary: fallback },
	);
}

function opArb(info: MapInfo, safe: boolean): fc.Arbitrary<Op> {
	const at = cellArb(info);
	const endpoint = biasedTo(info.endpoints, at);
	const kind = fc.constantFrom(...KINDS);
	const trainOps: readonly TrainOp[] = safe
		? SAFE_TRAIN_OPS
		: [...SAFE_TRAIN_OPS, ...UNSAFE_TRAIN_OPS];
	// why: a lock leaves a close train to pass a red signal, so only the property that lets the signaller cause SPADs locks, and it never does so in the safe one.
	const lock = safe
		? fc.constant(false)
		: fc.oneof({ weight: 3, arbitrary: fc.constant(true) }, fc.constant(false));
	const lockAhead = safe
		? []
		: [
				{
					weight: 6,
					arbitrary: fc.record({
						op: fc.constant("lockAhead" as const),
						pick: fc.nat(4),
						to: endpoint,
						kind,
					}),
				},
			];
	return fc.oneof(
		{ weight: 1, arbitrary: fc.constant({ op: "run" as const }) },
		{ weight: 1, arbitrary: fc.constant({ op: "pause" as const }) },
		{
			weight: 1,
			arbitrary: fc.record({
				op: fc.constant("setSpeed" as const),
				speed: fc.constantFrom(0.25, 1, 4, 16, 3),
			}),
		},
		{
			weight: 1,
			arbitrary: fc.record({
				op: fc.constant("checkRouteStart" as const),
				at,
				kind,
			}),
		},
		{
			weight: 8,
			arbitrary: fc.record({
				op: fc.constant("setRoute" as const),
				from: endpoint,
				to: endpoint,
				kind,
				via: fc.array(fc.constantFrom(...info.cells), { maxLength: 1 }),
			}),
		},
		{
			weight: 1,
			arbitrary: fc.constant({ op: "setAllAutoRoutes" as const }),
		},
		{
			weight: 1,
			arbitrary: fc.record({
				op: fc.constant("callOn" as const),
				at: biasedTo(info.signals, at),
			}),
		},
		{
			weight: 4,
			arbitrary: fc.record({
				op: fc.constant("cancelRoute" as const),
				at: endpoint,
				lock,
			}),
		},
		// why: picks a cell of a route that is set when it runs, so cuts along a route are tried often, not by luck.
		{
			weight: 6,
			arbitrary: fc.record({
				op: fc.constant("cancelInRoute" as const),
				route: fc.nat(4),
				index: fc.nat(30),
				nearSignal: fc.boolean(),
				lock,
			}),
		},
		...lockAhead,
		{
			weight: 3,
			arbitrary: fc.record({
				op: fc.constant("togglePoints" as const),
				at: biasedTo(info.switches, at),
			}),
		},
		// why: few fixtures have a crossing, so one that does clicks it often, and the rest only try the refusal.
		{
			weight: info.crossings.length > 0 ? 10 : 1,
			arbitrary: fc.record({
				op: fc.constant("toggleCrossing" as const),
				at: biasedTo(info.crossings, at),
			}),
		},
		{
			weight: 8,
			arbitrary: fc.record({
				op: fc.constant("advance" as const),
				steps: fc.oneof(
					{ weight: 3, arbitrary: fc.integer({ min: 1, max: 50 }) },
					{ weight: 2, arbitrary: fc.integer({ min: 200, max: 1200 }) },
				),
			}),
		},
		{
			weight: 3,
			arbitrary: fc.record({
				op: fc.constant("train" as const),
				command: fc.constantFrom(...trainOps),
				pick: fc.nat(4),
			}),
		},
	);
}

function trainCommand(state: SimState, command: TrainOp, pick: number) {
	const target = state.trains[pick % Math.max(1, state.trains.length)];
	const trainId = target?.id ?? 999;
	if (command === "skipActions") {
		return { type: command, trainId, toIndex: pick } satisfies SimCommand;
	}
	return { type: command, trainId } satisfies SimCommand;
}

/**
 * why: a cell off the map when no route is set, so the command is still a valid
 * refusal. `nearSignal` picks among the signals on the route and the cells
 * beside them, where the cutting rules differ.
 */
function cellInRoute(
	graph: RailGraph,
	state: SimState,
	pick: { route: number; index: number; nearSignal: boolean },
): Cell {
	const route = state.routes[pick.route % Math.max(1, state.routes.length)];
	if (!route) return { gx: -1, gy: -1 };
	const signalAt = (i: number): boolean => {
		const seg = route.segs[i];
		return seg !== undefined && isFacingSignal(graph, seg);
	};
	const near = route.segs.flatMap((_, i) =>
		signalAt(i - 1) || signalAt(i) || signalAt(i + 1) ? [i] : [],
	);
	const indices = pick.nearSignal && near.length > 0 ? near : route.segs.keys();
	const chosen = [...indices];
	const seg = route.segs[chosen[pick.index % Math.max(1, chosen.length)] ?? 0];
	return seg ? nodeOf(graph, seg.node).cell : { gx: -1, gy: -1 };
}

type LockAhead = Extract<Op, { op: "lockAhead" }>;

/** why: how long to wait, in steps, for a train to run up to the route. */
const LOCK_WAIT_STEPS = 600;

/** why: a route from the first signal ahead of a train, so a train is soon running towards a route that can then be cancelled too late for it. */
function routeAhead(graph: RailGraph, state: SimState, op: LockAhead) {
	const train = state.trains[op.pick % Math.max(1, state.trains.length)];
	let seg = train?.segs.at(-1) ?? null;
	for (let i = 0; seg && i < graph.nodes.length; i++) {
		seg = nextSeg(graph, state.lies, seg);
		if (seg && isFacingSignal(graph, seg)) break;
	}
	const from = seg ? nodeOf(graph, seg.node).cell : op.to;
	return {
		type: "setRoute",
		from,
		to: op.to,
		kind: op.kind,
		via: [],
	} satisfies SimCommand;
}

function toCommand(
	graph: RailGraph,
	state: SimState,
	op: Exclude<Op, { op: "advance" | "lockAhead" }>,
) {
	switch (op.op) {
		case "run":
		case "pause":
		case "setAllAutoRoutes":
			return { type: op.op } satisfies SimCommand;
		case "setSpeed":
			return { type: op.op, speed: op.speed } satisfies SimCommand;
		case "checkRouteStart":
			return { type: op.op, at: op.at, kind: op.kind } satisfies SimCommand;
		case "setRoute":
			return {
				type: op.op,
				from: op.from,
				to: op.to,
				kind: op.kind,
				via: op.via,
			} satisfies SimCommand;
		case "cancelInRoute":
			return {
				type: "cancelRoute",
				at: cellInRoute(graph, state, op),
				lock: op.lock,
			} satisfies SimCommand;
		case "cancelRoute":
			return { type: op.op, at: op.at, lock: op.lock } satisfies SimCommand;
		case "callOn":
		case "togglePoints":
		case "toggleCrossing":
			return { type: op.op, at: op.at } satisfies SimCommand;
		case "train":
			return trainCommand(state, op.command, op.pick);
	}
}

/** why: true when the next signal ahead is red and full brakes will not stop the train before it. One step's run is added, because brakes only bite from the next step. */
function cannotStopAtRed(
	graph: RailGraph,
	state: SimState,
	train: Train,
): boolean {
	let seg = train.segs.at(-1) ?? null;
	if (!seg || train.speed <= 0) return false;
	const { speed, brakeRate } = train;
	const needed = (speed * speed) / (2 * brakeRate) + speed * SIM_DT;
	let distance = segLength(graph, seg) - train.frontM;
	while (distance <= needed) {
		seg = nextSeg(graph, state.lies, seg);
		if (!seg) return false;
		if (isFacingSignal(graph, seg)) return state.aspects[seg.node] === 0;
		distance += segLength(graph, seg);
	}
	return false;
}

/** why: true when the front has gone into another cell, so this train is the one that ran into something. */
function movedOn(before: Train | undefined, after: Train): boolean {
	const was = before?.segs.at(-1);
	const is = after.segs.at(-1);
	return !was || !is || !sameSeg(was, is);
}

/** why: the property body; it throws with every broken invariant and the step it broke on. */
export class Harness {
	readonly engine: Engine;
	readonly safe: boolean;
	/** why: lets a test confirm that random play reaches the crossings it is meant to exercise. */
	handLowered = false;
	private ops = 0;
	/** why: trains that a cancelled route left too close to a red signal to stop. */
	private readonly excused = new Set<number>();
	/** why: trains that have run past a signal at clear, so from there on a route is meant to look after them. */
	private readonly signalled = new Set<number>();
	/** why: once an excused train has passed a red signal, or two have met off any route, a train is where no route expects it, so later trouble proves nothing. */
	disrupted = false;
	/** why: lets a test confirm that play with failures on really has some, and goes on after them. */
	failures = 0;
	stepsAfterFailure = 0;
	signalsFailedByRoute = 0;
	signalsFailedUnderTrain = 0;

	constructor(engine: Engine, safe: boolean) {
		this.engine = engine;
		this.safe = safe;
		this.assertClean(null, null, "setup");
	}

	apply(op: Op): void {
		this.ops++;
		if (op.op === "lockAhead") {
			this.lockAhead(op);
			return;
		}
		if (op.op === "advance") {
			for (let i = 0; i < op.steps; i++) {
				this.step(`advance step ${i + 1}`, { afterCommand: false });
				if (this.engine.state.run !== "running") return;
			}
			return;
		}
		const { graph, state } = this.engine;
		const cmd = toCommand(graph, state, op);
		const toggled =
			op.op === "togglePoints" ? nodeAt(this.engine.graph, op.at) : null;
		const toggledCrossing =
			op.op === "toggleCrossing" ? crossingIndexAt(graph, op.at) : null;
		this.send(cmd, toggled, JSON.stringify(op), toggledCrossing);
	}

	private send(
		cmd: SimCommand,
		toggled: number | null,
		during: string,
		toggledCrossing: number | null = null,
	): void {
		const prev = structuredClone(this.engine.state);
		const { ok } = this.engine.handle(cmd);
		this.assertClean(prev, toggled, during, {
			toggledCrossing,
			afterCommand: true,
			routeCancelled: ok && cmd.type === "cancelRoute",
		});
		this.countFailures(prev);
		this.closeMessages();
	}

	private step(during: string, extra: { afterCommand?: boolean } = {}): void {
		const prev = structuredClone(this.engine.state);
		this.engine.advance(SIM_DT);
		if (this.failures > 0) this.stepsAfterFailure++;
		this.countFailures(prev);
		this.assertClean(prev, null, during, extra);
		this.closeMessages();
	}

	/** why: a repair in the same step would hide one if only their number were compared. */
	private countFailures(prev: SimState): void {
		const { graph, state } = this.engine;
		for (const { node } of failedSince(prev, state)) {
			this.failures++;
			const { kind } = nodeOf(graph, node);
			if (kind !== "signal") continue;
			if (state.trains.some((t) => t.segs.some((s) => s.node === node)))
				this.signalsFailedUnderTrain++;
			else this.signalsFailedByRoute++;
		}
	}

	/** why: an open message holds the clock and refuses every command, so play would prove nothing after the first. */
	private closeMessages(): void {
		const { state } = this.engine;
		for (const { id } of [...state.messages]) {
			this.engine.handle({ type: "acknowledge", id });
		}
	}

	/** why: sets a route ahead of a train, waits until cancelling it needs a lock, then cancels it with one. */
	private lockAhead(op: LockAhead): void {
		const { graph, state } = this.engine;
		this.send(routeAhead(graph, state, op), null, "lockAhead sets a route");
		for (let i = 0; i < LOCK_WAIT_STEPS && state.run === "running"; i++) {
			const close = state.routes.find((route) => needsLock(this.engine, route));
			const first = close?.segs[0];
			if (first) {
				const at = nodeOf(graph, first.node).cell;
				this.send(
					{ type: "cancelRoute", at, lock: true },
					null,
					"lockAhead locks",
				);
				return;
			}
			this.step(`lockAhead waits, step ${i + 1}`);
		}
	}

	/**
	 * why: a train that runs into a route from the wrong end cancels it, as in
	 * RailOS, and its signals drop to red at once. RailOS also cancels a route
	 * without a lock when the only train near it is not on a route that leads
	 * there. A train too close to a signal then passes it, which is the
	 * railway's rule and not a fault. Every other SPAD still fails the safe
	 * property.
	 */
	private excuseTrainsCutOff(bySignaller: boolean): void {
		const { graph, state } = this.engine;
		const cancelled =
			this.engine
				.drainLog()
				.some((line) => line.text.endsWith("the route was cancelled")) ||
			bySignaller;
		for (const train of state.trains) {
			if (cancelled && cannotStopAtRed(graph, state, train)) {
				this.excused.add(train.id);
			}
			if (!this.excused.has(train.id)) continue;
			if (train.status === "spad") this.disrupted = true;
			else if (train.speed === 0) this.excused.delete(train.id);
		}
	}

	/**
	 * why: as in RailOS, a train obeys signals and nothing else. One that no
	 * signal has let on, or that has run off the end of its route, runs into a
	 * train ahead and through points set against it. That is the railway's rule.
	 * A train that a signal let onto a route must still never come to harm
	 * there, and none may meet road traffic.
	 */
	private excuseUnsignalledWrecks(prev: SimState): void {
		const { graph, state } = this.engine;
		const before = new Map(prev.trains.map((t) => [t.id, t]));
		const wrecked = state.trains.filter(
			(t) => isWrecked(t) && !isWrecked(before.get(t.id) ?? t),
		);
		const protectedHere = (train: Train): boolean => {
			const seg = train.segs.at(-1);
			if (!seg || !this.signalled.has(train.id)) return false;
			return prev.routes.some((r) => r.segs.some((s) => sameSeg(s, seg)));
		};
		const onCrossing = (train: Train): boolean => {
			const seg = train.segs.at(-1);
			return seg !== undefined && nodeOf(graph, seg.node).crossing !== null;
		};
		const ranInto = wrecked.filter(
			(t) => t.status === "derailed" || movedOn(before.get(t.id), t),
		);
		// why: a stray that comes the other way into the same cell in the same step is the one at fault, as it is when it gets there a step sooner.
		const metStray = (train: Train): boolean =>
			ranInto.some(
				(t) =>
					t !== train &&
					!protectedHere(t) &&
					t.segs.at(-1)?.node === train.segs.at(-1)?.node,
			);
		if (
			ranInto.length > 0 &&
			!ranInto.some((t) => (protectedHere(t) && !metStray(t)) || onCrossing(t))
		) {
			this.disrupted = true;
		}
		for (const train of state.trains) {
			const seg = train.segs.at(-1);
			if (!seg || isWrecked(train) || !movedOn(before.get(train.id), train))
				continue;
			if (isFacingSignal(graph, seg)) this.signalled.add(train.id);
		}
	}

	private assertClean(
		prev: SimState | null,
		toggledNode: number | null,
		during: string,
		{
			routeCancelled = false,
			...extra
		}: Pick<InvariantOptions, "toggledCrossing" | "afterCommand"> & {
			routeCancelled?: boolean;
		} = {},
	): void {
		if (this.safe) this.excuseTrainsCutOff(routeCancelled);
		if (this.safe && prev) this.excuseUnsignalledWrecks(prev);
		const broken = checkInvariants(this.engine, prev, {
			safe: this.safe && !this.disrupted,
			toggledNode,
			...extra,
		});
		this.handLowered ||= this.engine.state.crossings.some(
			(c) => c.manual && c.barriers === "down",
		);
		if (broken.length === 0) return;
		throw new Error(
			`after op ${this.ops} (${during}) at t=${this.engine.state.time.toFixed(1)}:\n  ${broken.join("\n  ")}`,
		);
	}
}

export class SimOp implements fc.Command<object, Harness> {
	readonly op: Op;
	constructor(op: Op) {
		this.op = op;
	}
	check(): boolean {
		return true;
	}
	run(_model: object, real: Harness): void {
		real.apply(this.op);
	}
	toString(): string {
		return JSON.stringify(this.op);
	}
}

function serviceArb(
	info: MapInfo,
	entries: readonly Entry[],
	i: number,
): fc.Arbitrary<Service> {
	return fc
		.record({
			entry: fc.constantFrom(...entries),
			startMin: fc.integer({ min: 0, max: 8 }),
			exits: fc.subarray(info.exits, { minLength: 1 }),
		})
		.map(({ entry, startMin, exits }) => {
			const start = t("06:00") + startMin * 60;
			const actions: Action[] = [
				{ kind: "startNew", time: start, rear: entry.rear, front: entry.front },
				{ kind: "finishExit", time: start + 600, exits },
			];
			return service(`1A${String(i + 1).padStart(2, "0")}`, actions);
		});
}

export interface Scenario {
	fixture: string;
	services: readonly Service[];
	placed: Entry[];
	running: boolean;
	ops: Iterable<fc.Command<object, Harness>>;
}

/** why: the map comes first so every generated cell, entry and exit belongs to it. */
export function scenarioArb(
	safe: boolean,
	onlyFailing = false,
): fc.Arbitrary<Scenario> {
	// why: a third of the runs are on lines with several signals, where a route has signals along it to be cut at.
	const fixtures = onlyFailing
		? fc.constantFrom(...CAN_FAIL)
		: fc.oneof(
				{ weight: 2, arbitrary: fc.constantFrom(...FIXTURES) },
				{ weight: 1, arbitrary: fc.constantFrom(...SIGNAL_ROWS) },
			);
	return fixtures.chain((fixture) => {
		const map = fixture.make();
		const info = mapInfo(map);
		const entries = safe ? protectedEntries(map, info.entries) : info.entries;
		const services: fc.Arbitrary<readonly Service[]> =
			entries.length === 0
				? fc.constant([])
				: fc
						.integer({ min: 0, max: 3 })
						.chain((n) =>
							fc.tuple(
								...Array.from({ length: n }, (_, i) =>
									serviceArb(info, entries, i),
								),
							),
						);
		return fc.record({
			fixture: fc.constant(fixture.name),
			services,
			placed: fc.array(fc.constantFrom(...info.placements), {
				maxLength: 3,
			}),
			running: fc.oneof(
				{ weight: 4, arbitrary: fc.constant(true) },
				{ weight: 1, arbitrary: fc.constant(false) },
			),
			ops: fc.commands([opArb(info, safe).map((op) => new SimOp(op))], {
				maxCommands: 60,
				size: "max",
			}),
		});
	});
}

/**
 * why: a train obeys signals only, so one with no facing signal before a level
 * crossing runs through it with the barriers up, before a crossed diagonal
 * runs into whatever is on the other, and before points set against it
 * derails, however the rest is signalled.
 */
function protectedAhead(
	graph: RailGraph,
	lies: readonly number[],
	segs: readonly Seg[],
): boolean {
	const seen = new Set<number>();
	for (let seg = segs.at(-1) ?? null; seg && !seen.has(seg.node); ) {
		seen.add(seg.node);
		const next = nextSeg(graph, lies, seg);
		if (!next || isFacingSignal(graph, next)) return true;
		if (nodeOf(graph, next.node).crossing !== null) return false;
		if (diagonalKeysOf(graph, next).length > 0) return false;
		if (liesAgainst(graph, lies, next)) return false;
		seg = next;
	}
	return true;
}

/** why: a service that enters with nothing to stop it can crash by itself, so the safe property leaves that way in out. */
function protectedEntries(map: Map_, entries: readonly Entry[]): Entry[] {
	const graph = buildGraph(map);
	const lies = graph.nodes.map((n) => n.defaultLie);
	return entries.filter(({ rear, front }) => {
		const position = startPosition(graph, lies, rear, front);
		return !position || protectedAhead(graph, lies, position.segs);
	});
}

/** why: placements that do not fit, or that would overlap a train already placed, are skipped rather than discarded. */
function placeTrains(
	engine: Engine,
	placed: readonly Entry[],
	safe: boolean,
): void {
	const { graph, state } = engine;
	for (const { rear, front } of placed) {
		const position = startPosition(graph, state.lies, rear, front);
		if (!position) continue;
		const taken = trainKeys(graph, state.trains);
		if (position.segs.some((s) => holderOf(graph, taken, s) !== undefined))
			continue;
		// why: a service is never started there, and part of the train would already be through the points.
		if (position.segs.some((s) => liesAgainst(graph, state.lies, s))) continue;
		if (safe && !protectedAhead(graph, state.lies, position.segs)) continue;
		const id = state.nextTrainId++;
		const headcode = `9Z${String(id).padStart(2, "0")}`;
		const train = trainFromSpec(id, headcode, "", TRAIN, {
			ref: headcode,
			repeat: 0,
			index: 0,
			at: null,
			arrivedAt: null,
			lastActionAt: 0,
			releaseAt: null,
			extraDwell: 0,
			heldReported: false,
			done: false,
		});
		train.segs = position.segs;
		train.frontM = position.frontM;
		state.trains.push(train);
	}
}

/** why: one in a few, so points and signals fail in a short run and also work in it. Restrictions come every other minute, the most the rules allow. */
const FAILING_CHANCES = {
	points: { minor: 3, moderate: 3, major: 3 },
	signal: { minor: 4, moderate: 4, major: 4 },
	trackDays: { minor: 0, moderate: 0, major: 0 },
};

/** why: with a `failingSeed`, points and signals fail often, and that seed says when. */
export function runScenario(
	scenario: Scenario,
	safe: boolean,
	failingSeed?: number,
) {
	const fixture = FIXTURES.find((f) => f.name === scenario.fixture);
	if (!fixture) throw new Error(`no fixture ${scenario.fixture}`);
	const engine = createEngine({
		map: fixture.make(),
		timetable: timetable([...scenario.services]),
		seed: failingSeed ?? 0,
		chances: FAILING_CHANCES,
	});
	if (failingSeed !== undefined) {
		engine.handle({ type: "setFailureMode", mode: "major" });
	}
	placeTrains(engine, scenario.placed, safe);
	engine.handle({ type: "setSpeed", speed: 1 });
	if (scenario.running) engine.handle({ type: "run" });
	const harness = new Harness(engine, safe);
	fc.modelRun(() => ({ model: {}, real: harness }), scenario.ops);
	return {
		engine,
		handLowered: harness.handLowered,
		disrupted: harness.disrupted,
		failures: harness.failures,
		stepsAfterFailure: harness.stepsAfterFailure,
		signalsFailedByRoute: harness.signalsFailedByRoute,
		signalsFailedUnderTrain: harness.signalsFailedUnderTrain,
	};
}
