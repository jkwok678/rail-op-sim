import {
	crossingDiagonal,
	diagonalKeysOf,
	type GraphPath,
	type NodeId,
	nodeOf,
	occKeyOf,
	type RailGraph,
	type Seg,
	type Step,
	stepFrom,
} from "./graph";
import type { Route, SimState, Train } from "./types";

/** why: a segment holds its rail and any crossed diagonal it touches. */
export function hold<T>(
	graph: RailGraph,
	held: Map<number, T>,
	seg: Seg,
	holder: T,
): void {
	held.set(occKeyOf(graph, seg), holder);
	for (const key of diagonalKeysOf(graph, seg)) held.set(key, holder);
}

/**
 * why: for a few segments against many, where gathering all the keys first
 * costs far more than looking. The nodes are compared first because that rules
 * out nearly every segment.
 */
export function sharesRail(
	graph: RailGraph,
	held: readonly Seg[],
	seg: Seg,
): boolean {
	return held.some(
		(other) =>
			other.node === seg.node &&
			occKeyOf(graph, other) === occKeyOf(graph, seg),
	);
}

/** why: a diagonal never crosses itself, so one train may follow another over the corner. */
export function crossesDiagonal(
	graph: RailGraph,
	held: readonly Seg[],
	seg: Seg,
): boolean {
	return diagonalKeysOf(graph, seg).some((key) =>
		held.some((other) =>
			diagonalKeysOf(graph, other).includes(crossingDiagonal(key)),
		),
	);
}

/**
 * why: keyed by `occKeys`, so a flyover's two rails are separate and every
 * other cell is one key however many rails it has. Crossed diagonals are held
 * as well as cells, so look a segment up with `holderOf`.
 */
export function trainKeys(
	graph: RailGraph,
	trains: readonly Train[],
): Map<number, number> {
	const keys = new Map<number, number>();
	for (const train of trains) {
		for (const seg of train.segs) hold(graph, keys, seg, train.id);
	}
	return keys;
}

/** why: a route that is still being set, or locked, already holds its rails, so another route cannot take them. */
export function routeKeys(
	graph: RailGraph,
	state: SimState,
): Map<number, Route> {
	const keys = new Map<number, Route>();
	for (const route of state.routes) holdRoute(graph, keys, route);
	if (state.pending) holdRoute(graph, keys, state.pending.route);
	for (const { route } of state.lockedRoutes) holdRoute(graph, keys, route);
	return keys;
}

function holdRoute(
	graph: RailGraph,
	keys: Map<number, Route>,
	route: Route,
): void {
	for (const seg of route.segs) hold(graph, keys, seg, route);
}

/**
 * why: the held key of a diagonal that crosses this segment. A diagonal never
 * fouls itself, so one train may follow another over the corner.
 */
export function fouledKey(
	graph: RailGraph,
	held: { has(key: number): boolean },
	seg: Seg,
): number | undefined {
	for (const key of diagonalKeysOf(graph, seg)) {
		const crossing = crossingDiagonal(key);
		if (held.has(crossing)) return crossing;
	}
	return undefined;
}

/** why: what stops this segment being used, whether it is on the same rail or on a diagonal that crosses it. */
export function holderOf<T>(
	graph: RailGraph,
	held: ReadonlyMap<number, T>,
	seg: Seg,
): T | undefined {
	const own = occKeyOf(graph, seg);
	const key = held.has(own) ? own : fouledKey(graph, held, seg);
	return key === undefined ? undefined : held.get(key);
}

export const sameSeg = (a: Seg, b: Seg): boolean =>
	a.node === b.node && a.entry === b.entry && a.exit === b.exit;

/** why: the lie is ignored here. The caller picks a path once it knows which way the points are thrown. */
export function pathsFrom(
	graph: RailGraph,
	node: NodeId,
	entry: number,
): GraphPath[] {
	return nodeOf(graph, node).paths.filter((p) => p.entry === entry);
}

/**
 * why: facing a switch follows the lie. Trailing one takes the only way out,
 * even when the switch lies the other way.
 */
export function followSeg(
	graph: RailGraph,
	lies: readonly number[],
	step: Step,
): Seg | null {
	const options = pathsFrom(graph, step.node, step.entry);
	const [first] = options;
	if (!first) return null;
	const chosen =
		options.length === 1
			? first
			: (options.find((p) => p.rail === lies[step.node]) ?? first);
	return { node: step.node, entry: chosen.entry, exit: chosen.exit };
}

export function liesAgainst(
	graph: RailGraph,
	lies: readonly number[],
	seg: Seg,
): boolean {
	const node = nodeOf(graph, seg.node);
	if (node.kind !== "switch") return false;
	const path = node.paths.find(
		(p) => p.entry === seg.entry && p.exit === seg.exit,
	);
	return path !== undefined && path.rail !== lies[seg.node];
}

export function nextSeg(
	graph: RailGraph,
	lies: readonly number[],
	seg: Seg,
): Seg | null {
	const step = stepFrom(graph, seg.node, seg.exit);
	return step ? followSeg(graph, lies, step) : null;
}
