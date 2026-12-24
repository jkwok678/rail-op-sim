import { linkOffset } from "../../railway/map/map-connectivity";
import type { Cell } from "../../railway/timetable/types";
import type { Engine } from "../engine";
import {
	endsAtBuffers,
	isFacingSignal,
	leavesMap,
	type NodeId,
	nodeAt,
	nodeOf,
	occKeyOf,
	type RailGraph,
	type Seg,
	stepFrom,
} from "../graph";
import { holderOf, liesAgainst, routeKeys, trainKeys } from "../occupancy";
import type { Route, SimState } from "../types";
import { referenceAspects } from "./referenceAspects";

/** why: RailOS releases a lock after two minutes; written out here so the engine's own constant is not trusted. */
const LOCK_SECONDS = 120;

export interface InvariantOptions {
	/** why: the safe property forbids any SPAD or crash; the any-operation one lets the signaller cause them. */
	safe: boolean;
	/** why: a lie change is only legitimate from `togglePoints` on that node, or from a route committing. */
	toggledNode?: NodeId | null;
	/** why: the index of the crossing a `toggleCrossing` named, the only thing that may start a hand-lowered one rising. */
	toggledCrossing?: number | null;
	/** why: a command can cancel a route and let barriers rise in the same call, so only the state after it shows what was over them. */
	afterCommand?: boolean;
}

/** why: built by hand, not with `trainKeys`, whose `Map.set` keeps only the last train on a shared key. */
function occupantsByKey(
	graph: RailGraph,
	state: SimState,
): Map<number, Set<number>> {
	const byKey = new Map<number, Set<number>>();
	for (const train of state.trains) {
		for (const seg of train.segs) {
			const key = occKeyOf(graph, seg);
			const ids = byKey.get(key) ?? new Set<number>();
			ids.add(train.id);
			byKey.set(key, ids);
		}
	}
	return byKey;
}

function checkOccupancy(graph: RailGraph, state: SimState, out: string[]) {
	const crashed = new Set(
		state.trains.filter((t) => t.status === "crashed").map((t) => t.id),
	);
	for (const [key, ids] of occupantsByKey(graph, state)) {
		if (ids.size < 2) continue;
		if ([...ids].every((id) => crashed.has(id))) continue;
		out.push(`I1: trains ${[...ids].join(", ")} share occupancy key ${key}`);
	}
}

interface CornerHolder {
	name: string;
	segs: readonly Seg[];
	kind: "train" | "crashed" | "route" | "pending";
}

/**
 * why: a train may reach a corner while a route over it is still setting. The
 * route is then given up when it comes to commit, as on any other track.
 */
function mayCross(a: CornerHolder, b: CornerHolder): boolean {
	const kinds = [a.kind, b.kind];
	if (kinds.every((kind) => kind === "crashed")) return true;
	return kinds.includes("pending") && !kinds.includes("route");
}

/**
 * why: worked out from where the cells are, not from `graph.diagonals`, so a
 * corner that `buildGraph` misses is still caught. Null off a joined diagonal.
 */
function cornerOf(graph: RailGraph, seg: Seg, link: number) {
	const [dx, dy] = linkOffset(link);
	if (dx === 0 || dy === 0) return null;
	const node = nodeOf(graph, seg.node);
	const { gx, gy } = node.cell;
	const beyond = nodeAt(graph, { gx: gx + dx, gy: gy + dy });
	if (node.deadEnd === link || beyond === null) return null;
	if (stepFrom(graph, seg.node, link)?.node !== beyond) return null;
	return { at: `${gx + dx / 2},${gy + dy / 2}`, rising: dx === dy };
}

function checkCorners(graph: RailGraph, state: SimState, out: string[]) {
	const holders: CornerHolder[] = [
		...state.trains.map((t) => ({
			name: `train ${t.id}`,
			segs: t.segs,
			kind: t.status === "crashed" ? ("crashed" as const) : ("train" as const),
		})),
		...routesOf(state).map((r) => ({
			name: `route ${r.id}`,
			segs: r.segs,
			kind:
				r === state.pending?.route ? ("pending" as const) : ("route" as const),
		})),
		...state.lockedRoutes.map((l) => ({
			name: `locked route ${l.route.id}`,
			segs: l.route.segs,
			kind: "route" as const,
		})),
	];
	const rising = new Map<string, Set<CornerHolder>>();
	const falling = new Map<string, Set<CornerHolder>>();
	for (const holder of holders) {
		for (const seg of holder.segs) {
			for (const link of [seg.entry, seg.exit]) {
				const corner = cornerOf(graph, seg, link);
				if (!corner) continue;
				const side = corner.rising ? rising : falling;
				const there = side.get(corner.at) ?? new Set();
				side.set(corner.at, there.add(holder));
			}
		}
	}
	for (const [at, ups] of rising) {
		for (const a of ups) {
			for (const b of falling.get(at) ?? []) {
				if (a === b || mayCross(a, b)) continue;
				out.push(`I5: ${a.name} and ${b.name} cross at the corner ${at}`);
			}
		}
	}
}

const routesOf = (state: SimState): Route[] =>
	state.pending ? [...state.routes, state.pending.route] : state.routes;

const covers = (route: Route, node: NodeId): boolean =>
	route.segs.some((s) => s.node === node);

/** why: a click throws the other end of a crossover too. Only that the two are joined is checked here. */
const meetsPoints = (graph: RailGraph, a: NodeId, b: NodeId): boolean =>
	[0, 1, 2, 3, 5, 6, 7, 8].some((link) => stepFrom(graph, a, link)?.node === b);

function checkSwitchMoves(
	graph: RailGraph,
	prev: SimState,
	state: SimState,
	toggledNode: NodeId | null,
	out: string[],
) {
	const prevOccupied = trainKeys(graph, prev.trains);
	const prevRouteIds = new Set(prev.routes.map((r) => r.id));
	for (const node of graph.nodes) {
		if (node.kind !== "switch") continue;
		const before = prev.lies[node.id];
		const after = state.lies[node.id];
		if (before === after) continue;
		const where = `switch ${node.cell.gx},${node.cell.gy} (${before}→${after})`;
		if (node.occKeys.some((k) => prevOccupied.has(k))) {
			out.push(`I2: ${where} moved while a train was on it`);
		}
		if (prev.routes.some((r) => covers(r, node.id))) {
			out.push(`I2: ${where} moved while locked by a set route`);
		}
		// why: in prestart a route commits in the same command, so it was never pending.
		const committedAtOnce = state.routes.some(
			(r) =>
				!prevRouteIds.has(r.id) &&
				r.segs.some(
					(s) =>
						s.node === node.id &&
						node.paths.some(
							(p) =>
								p.entry === s.entry && p.exit === s.exit && p.rail === after,
						),
				),
		);
		// why: a route that commits can be released or cancelled later in the same step, so only the pending lies are evidence.
		const pendingCommitted =
			prev.pending !== null &&
			state.pending?.route.id !== prev.pending.route.id &&
			prev.pending.lies.some(([n, rail]) => n === node.id && rail === after);
		const toggledFree =
			toggledNode !== null &&
			(toggledNode === node.id || meetsPoints(graph, toggledNode, node.id)) &&
			!(prev.pending && covers(prev.pending.route, node.id));
		if (!committedAtOnce && !pendingCommitted && !toggledFree) {
			out.push(`I2: ${where} moved with no route committing and no toggle`);
		}
	}
}

/** why: read from both sides of the call, so points that fail in it must not move in it either. */
function checkFailedPoints(
	graph: RailGraph,
	prev: SimState | null,
	state: SimState,
	out: string[],
) {
	const failed = new Set(
		[...(prev?.failures ?? []), ...state.failures].map((f) => f.node),
	);
	for (const node of failed) {
		if (prev && prev.lies[node] !== state.lies[node]) {
			out.push(`I13: failed points ${node} moved`);
		}
	}
	const waiting = new Set(state.failures.map((f) => f.node));
	for (const route of routesOf(state)) {
		for (const seg of route.segs) {
			if (waiting.has(seg.node) && liesAgainst(graph, state.lies, seg)) {
				out.push(
					`I13: route ${route.id} needs failed points ${seg.node} the other way`,
				);
			}
		}
	}
}

export const failedSince = (prev: SimState, state: SimState) =>
	state.failures.filter((f) => !prev.failures.some((p) => p.node === f.node));

/**
 * why: a failed signal is red whatever lies ahead. One that fails was red
 * already, or has a train running onto it, so it never drops in front of a
 * train too close to stop. That is why failures need no excuse in safe play.
 */
function checkFailedSignals(
	graph: RailGraph,
	prev: SimState | null,
	state: SimState,
	out: string[],
) {
	for (const { node } of state.failures) {
		if (nodeOf(graph, node).kind === "signal" && state.aspects[node] !== 0) {
			out.push(`I14: failed signal ${node} is not red`);
		}
	}
	for (const { node } of prev ? failedSince(prev, state) : []) {
		if (nodeOf(graph, node).kind !== "signal" || !prev?.aspects[node]) continue;
		const passed = state.trains.some((t) =>
			t.segs.some((s) => s.node === node && isFacingSignal(graph, s)),
		);
		if (!passed) out.push(`I14: signal ${node} failed while clear ahead`);
	}
}

function checkRoutesLocked(graph: RailGraph, state: SimState, out: string[]) {
	for (const route of state.routes) {
		for (const seg of route.segs) {
			if (liesAgainst(graph, state.lies, seg)) {
				const { gx, gy } = nodeOf(graph, seg.node).cell;
				out.push(
					`I2: route ${route.id} needs points ${gx},${gy} the other way`,
				);
			}
		}
	}
}

function checkRouteConflicts(graph: RailGraph, state: SimState, out: string[]) {
	const holder = new Map<number, string>();
	for (const route of routesOf(state)) {
		for (const seg of route.segs) {
			const key = occKeyOf(graph, seg);
			const other = holder.get(key);
			if (other !== undefined) {
				out.push(`I3: routes ${other} and ${route.id} both hold key ${key}`);
			}
			holder.set(key, route.id);
		}
	}
}

/**
 * why: worked out from the node ids and cells, not with `lockedHolder` or
 * `routeKeys`, so a bug there that lets a route onto locked track is still
 * caught. A crossed corner is caught by `checkCorners`.
 */
function checkLocks(
	graph: RailGraph,
	prev: SimState | null,
	state: SimState,
	out: string[],
) {
	const ids = new Set(routesOf(state).map((r) => r.id));
	for (const { route, releaseAt } of state.lockedRoutes) {
		if (ids.has(route.id)) {
			out.push(`I8: locked route ${route.id} is also a set route`);
		}
		if (releaseAt <= state.time || releaseAt > state.time + LOCK_SECONDS) {
			out.push(
				`I8: locked route ${route.id} is due at ${releaseAt}, now ${state.time}`,
			);
		}
		for (const seg of route.segs) {
			const key = occKeyOf(graph, seg);
			const overlaps = routesOf(state).filter((r) =>
				r.segs.some((s) => occKeyOf(graph, s) === key),
			);
			for (const other of overlaps) {
				out.push(`I8: route ${other.id} runs over locked route ${route.id}`);
			}
			if (isFacingSignal(graph, seg) && state.aspects[seg.node] !== 0) {
				out.push(
					`I8: signal ${seg.node} on locked route ${route.id} is not red`,
				);
			}
		}
	}
	for (const { route } of prev?.lockedRoutes ?? []) {
		for (const seg of route.segs) {
			if (prev?.lies[seg.node] !== state.lies[seg.node]) {
				out.push(`I8: points ${seg.node} moved under locked route ${route.id}`);
			}
		}
	}
}

function checkTrainShape(graph: RailGraph, state: SimState, out: string[]) {
	for (const train of state.trains) {
		if (train.segs.length === 0) {
			out.push(`I4: train ${train.id} covers no segments`);
		}
		for (let i = 1; i < train.segs.length; i++) {
			const a = train.segs[i - 1];
			const b = train.segs[i];
			if (!a || !b) continue;
			const step = stepFrom(graph, a.node, a.exit);
			if (step?.node !== b.node || step.entry !== b.entry) {
				out.push(`I4: train ${train.id} segments ${i - 1}→${i} do not join`);
			}
		}
	}
}

/** why: a route is taken away under a train as it runs on, and cancelled when it runs on the wrong way, so only an automatic route may have a train on it. */
function checkNoRouteUnderTrain(
	graph: RailGraph,
	state: SimState,
	out: string[],
) {
	const occupied = trainKeys(graph, state.trains);
	for (const route of [
		...state.routes,
		...state.lockedRoutes.map((l) => l.route),
	]) {
		if (route.kind === "auto") continue;
		if (route.segs.some((seg) => occupied.has(occKeyOf(graph, seg)))) {
			out.push(`I4: route ${route.id} still holds track under a train`);
		}
	}
}

/** why: a train or a cut that takes cells out of the middle would leave the ones behind it held for ever. */
function checkRoutesJoined(graph: RailGraph, state: SimState, out: string[]) {
	for (const route of [
		...routesOf(state),
		...state.lockedRoutes.map((l) => l.route),
	]) {
		route.segs.slice(1).forEach((seg, i) => {
			const before = route.segs[i];
			const step = before && stepFrom(graph, before.node, before.exit);
			if (step?.node === seg.node && step.entry === seg.entry) return;
			out.push(`I4: route ${route.id} segments ${i}→${i + 1} do not join`);
		});
	}
}

function checkDepartures(graph: RailGraph, state: SimState, out: string[]) {
	const exits = state.departures.map((d) => d.exit);
	if (new Set(exits).size !== exits.length) {
		out.push(`I4: two departures are kept for one exit: ${exits.join(", ")}`);
	}
	for (const { exit, clearsAt } of state.departures) {
		const kept = state.routes.some(
			(r) => r.kind === "auto" && r.segs.at(-1)?.node === exit,
		);
		if (!kept) out.push(`I4: a departure is kept at ${exit} with no route`);
		if (nodeOf(graph, exit).kind !== "exit") {
			out.push(`I4: a train left at node ${exit}, which is not an exit`);
		}
		const [yellow, doubleYellow, green] = clearsAt;
		if (!(yellow < doubleYellow && doubleYellow < green)) {
			out.push(`I4: signals before exit ${exit} clear out of order`);
		}
	}
}

/**
 * why: an automatic or preferred route stops short of a signal or at an exit
 * or buffers, and an automatic one also starts at a signal or an exit. A
 * preferred route loses its rear to a passing train, so only its end is checked.
 */
function checkRouteEnds(graph: RailGraph, state: SimState, out: string[]) {
	for (const route of state.routes) {
		if (route.kind === "unrestricted") continue;
		const first = route.segs[0];
		const last = route.segs.at(-1);
		if (!first || !last) {
			out.push(`I6: route ${route.id} holds no segments`);
			continue;
		}
		const step = stepFrom(graph, last.node, last.exit);
		const beyond = step ? nodeOf(graph, step.node) : null;
		const signalAhead =
			step !== null &&
			beyond !== null &&
			beyond.signalExit !== null &&
			beyond.paths.some(
				(p) => p.entry === step.entry && p.exit === beyond.signalExit,
			);
		const endsValidly =
			leavesMap(graph, last) || endsAtBuffers(graph, last) || signalAhead;
		if (!endsValidly) {
			out.push(`I6: ${route.kind} route ${route.id} does not end at a signal`);
		}
		const dead = nodeOf(graph, first.node).deadEnd;
		const startsValidly =
			isFacingSignal(graph, first) || (dead !== null && first.entry === dead);
		if (route.kind === "auto" && !startsValidly) {
			out.push(`I6: automatic route ${route.id} does not start at a signal`);
		}
	}
}

/**
 * why: a barrier that starts to rise must have had no train or route over it.
 * A step looks at the state it began from. A command, such as a cancel before
 * the clock starts, looks at the state it left. Locks are read after either,
 * because a step lets go of the ones whose time is up before it works barriers.
 */
function checkCrossingRises(
	graph: RailGraph,
	prev: SimState,
	state: SimState,
	{ toggledCrossing = null, afterCommand = false }: InvariantOptions,
	out: string[],
) {
	const evidence = afterCommand ? state : prev;
	const trains = trainKeys(graph, evidence.trains);
	const routes = routeKeys(graph, {
		...evidence,
		lockedRoutes: state.lockedRoutes,
	});
	graph.crossings.forEach((lc, i) => {
		const before = prev.crossings[i];
		const after = state.crossings[i];
		if (!before || !after) return;
		const where = `crossing ${i} at ${nodeOf(graph, lc.nodes[0] ?? 0).cell.gx}`;
		if (after.manual && after.barriers === "up") {
			out.push(`I7: ${where} is up but still marked as lowered by hand`);
		}
		if (before.manual && !after.manual && after.barriers !== "up") {
			out.push(`I7: ${where} lost its hand-lowered mark before it was up`);
		}
		const rising =
			before.barriers === "down" &&
			(after.barriers === "raising" || after.barriers === "up");
		if (!rising) return;
		if (before.manual && toggledCrossing !== i) {
			out.push(`I7: ${where} was lowered by hand and rose by itself`);
		}
		const keys = lc.nodes.flatMap((id) => nodeOf(graph, id).occKeys);
		if (keys.some((key) => trains.has(key))) {
			out.push(`I7: ${where} began to rise under a train`);
		}
		if (keys.some((key) => routes.has(key))) {
			out.push(`I7: ${where} began to rise under a route`);
		}
	});
}

function checkReferences(state: SimState, out: string[]) {
	const live = new Set(state.trains.map((t) => t.id));
	const callOnHolders = new Set(
		state.trains.flatMap((t) =>
			t.allowedCallOnNode === null ? [] : [t.allowedCallOnNode],
		),
	);
	for (const node of state.callingOnSignals) {
		if (!callOnHolders.has(node)) {
			out.push(`I4: signal node ${node} shows calling-on for no train`);
		}
	}
	for (const run of state.runs) {
		if (run.status === "running" && run.trainId !== null) {
			if (!live.has(run.trainId)) {
				out.push(
					`I4: run ${run.ref}#${run.repeat} points at gone train ${run.trainId}`,
				);
			}
		}
	}
}

function checkAspects(graph: RailGraph, state: SimState, out: string[]) {
	const occupied = trainKeys(graph, state.trains);
	const fresh = referenceAspects(graph, state, (route, i) => {
		const seg = route.segs[i];
		return seg !== undefined && holderOf(graph, occupied, seg) !== undefined;
	});
	for (const node of graph.nodes) {
		const aspect = state.aspects[node.id] ?? 0;
		if (aspect !== (fresh[node.id] ?? 0)) {
			out.push(
				`I4: signal ${node.id} shows ${aspect}, recomputed ${fresh[node.id]}`,
			);
		}
		if (aspect === 0) continue;
		if (!clearAhead(graph, state, occupied, node.id)) {
			out.push(
				`I4: signal ${node.id} shows ${aspect} with no clear route ahead of it`,
			);
		}
	}
}

/**
 * why: worked out from the state alone, not with `referenceAspects`, so a bug
 * there that clears a signal into a train or an open crossing is still caught.
 * Only the section up to the next signal on the route must be clear; beyond
 * it, that signal's own red protects the train.
 */
function clearAhead(
	graph: RailGraph,
	state: SimState,
	occupied: ReadonlyMap<number, number>,
	signal: NodeId,
): boolean {
	return state.routes.some((route) => {
		const from = route.segs.findIndex(
			(s) => s.node === signal && isFacingSignal(graph, s),
		);
		if (from < 0) return false;
		const next = route.segs.findIndex(
			(s, i) => i > from && isFacingSignal(graph, s),
		);
		const section = route.segs.slice(from, next < 0 ? undefined : next);
		return section.every((seg) => {
			if (occupied.has(occKeyOf(graph, seg))) return false;
			const crossing = nodeOf(graph, seg.node).crossing;
			return (
				crossing === null || state.crossings[crossing]?.barriers === "down"
			);
		});
	});
}

/** why: points cannot move under a train, so any but its front cell lying against it means it ran through them and stayed on. */
function checkDerailed(graph: RailGraph, state: SimState, out: string[]) {
	for (const train of state.trains) {
		for (const seg of train.segs.slice(0, -1)) {
			if (!liesAgainst(graph, state.lies, seg)) continue;
			out.push(`I12: train ${train.id} ran through points set against it`);
		}
	}
}

/** why: every violation is listed, so one failing case shows every invariant it broke. */
export function checkInvariants(
	engine: Engine,
	prev: SimState | null,
	options: InvariantOptions,
): string[] {
	const { graph, state } = engine;
	const { safe, toggledNode = null } = options;
	const out: string[] = [];
	checkOccupancy(graph, state, out);
	if (prev) checkSwitchMoves(graph, prev, state, toggledNode, out);
	if (prev) checkCrossingRises(graph, prev, state, options, out);
	checkFailedPoints(graph, prev, state, out);
	checkFailedSignals(graph, prev, state, out);
	checkRoutesLocked(graph, state, out);
	checkRouteConflicts(graph, state, out);
	checkLocks(graph, prev, state, out);
	checkCorners(graph, state, out);
	checkTrainShape(graph, state, out);
	checkDerailed(graph, state, out);
	checkNoRouteUnderTrain(graph, state, out);
	checkRoutesJoined(graph, state, out);
	checkRouteEnds(graph, state, out);
	checkReferences(state, out);
	checkDepartures(graph, state, out);
	checkAspects(graph, state, out);
	const { spads, crashedTrains, derailments } = state.counters;
	if (safe && spads + crashedTrains + derailments > 0) {
		out.push(
			`safe: ${spads} SPADs, ${crashedTrains} crashed trains and ${derailments} derailments`,
		);
	}
	return out;
}

/** why: the crossing a click on this cell names, or null off a crossing. */
export function crossingIndexAt(graph: RailGraph, at: Cell): number | null {
	const id = nodeAt(graph, at);
	return id === null ? null : nodeOf(graph, id).crossing;
}

/**
 * why: the scenario tests build engines through this, so every command and
 * every `advance` they make is checked too. Switch moves are only checked per
 * command: across a long `advance` a route can commit, release and another
 * commit, which the per-step property checks instead.
 */
export function checkEveryCall(engine: Engine): Engine {
	const handle = engine.handle.bind(engine);
	const advance = engine.advance.bind(engine);
	const assertClean = (
		prev: SimState | null,
		toggledNode: NodeId | null,
		toggledCrossing: number | null = null,
	) => {
		const broken = checkInvariants(engine, prev, {
			safe: false,
			toggledNode,
			toggledCrossing,
			afterCommand: prev !== null,
		});
		if (broken.length > 0) {
			throw new Error(
				`interlocking invariants broken:\n  ${broken.join("\n  ")}`,
			);
		}
	};
	engine.handle = (cmd) => {
		const prev = structuredClone(engine.state);
		const result = handle(cmd);
		const toggled =
			cmd.type === "togglePoints" ? nodeAt(engine.graph, cmd.at) : null;
		const crossing =
			cmd.type === "toggleCrossing"
				? crossingIndexAt(engine.graph, cmd.at)
				: null;
		assertClean(prev, toggled, crossing);
		return result;
	};
	engine.advance = (seconds) => {
		advance(seconds);
		assertClean(null, null);
	};
	return engine;
}
