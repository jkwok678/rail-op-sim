/**
 * why: approach locking, after RailOS. A route cancelled in front of a moving
 * train stays held for two minutes, so nothing else can use its track and no
 * points move in front of a train that runs on. A lock lives apart from
 * `state.routes`, so the signals never see it and none can clear along it.
 * Otherwise a train treats it as a set route: it gives way under a train that
 * runs along it, and goes altogether when one enters it the wrong way.
 */

import type { NodeId, RailGraph, Seg } from "./graph";
import { isFacingSignal, occKeyOf, stepFrom } from "./graph";
import { hold, holderOf, sameSeg, trainKeys } from "./occupancy";
import type { CommandResult, Route, SimState } from "./types";

/** why: RailOS releases a locked route after two minutes of timetable time. */
const LOCK_S = 120;

/** why: RailOS takes a train this many running signals back to have room to stop. */
const SIGNALS_TO_STOP = 3;

export const LOCKED_MESSAGE =
	"That track is locked for two minutes after a route was cancelled.";

export const ALREADY_LOCKED_MESSAGE = "That route is already locked.";

/** why: a locked route still leads a train on, so it counts as much as a set one. */
export function routeInto(
	graph: RailGraph,
	state: SimState,
	{ node, entry }: Seg,
): Route | undefined {
	const before = stepFrom(graph, node, entry);
	const routes = [...state.routes, ...state.lockedRoutes.map((l) => l.route)];
	return routes.find((route) => {
		const last = route.segs.at(-1);
		return last?.node === before?.node && last?.exit === before?.entry;
	});
}

/** why: back from one cell of a route to its start, then through each route that leads into it. */
function* cellsBack(
	graph: RailGraph,
	state: SimState,
	route: Route,
	from: number,
): Generator<Seg> {
	const seen = new Set<Route>();
	let current: Route | undefined = route;
	let end = from + 1;
	while (current && !seen.has(current)) {
		seen.add(current);
		const [first]: Seg[] = current.segs;
		yield* current.segs.slice(0, end).reverse();
		current = first && routeInto(graph, state, first);
		end = Number.POSITIVE_INFINITY;
	}
}

/**
 * why: RailOS asks for a lock when a moving train is on the part cancelled, or
 * is coming towards it along this route or the ones that lead into it. A train
 * stopped, a red signal, or three running signals in between protect it. So
 * does having no route: a train off any route is already at its own risk,
 * unless it is on the last cell before one. `from` is the cell to look back
 * from, which for a cut after a signal is just past that signal.
 */
export function lockRequired(
	graph: RailGraph,
	state: SimState,
	route: Route,
	removed: readonly Seg[],
	from: number,
): boolean {
	const moving = state.trains.filter((t) => t.speed > 0);
	const underWay = trainKeys(graph, moving);
	if (removed.some((seg) => underWay.has(occKeyOf(graph, seg)))) return true;
	const fronts = moving.flatMap((t) => t.segs.slice(-1));
	const occupied = trainKeys(graph, state.trains);
	let signals = 0;
	let rearmost: Seg | undefined;
	for (const seg of cellsBack(graph, state, route, from)) {
		if (occupied.has(occKeyOf(graph, seg))) {
			return fronts.some((front) => sameSeg(front, seg));
		}
		if (isFacingSignal(graph, seg)) {
			signals++;
			if (state.aspects[seg.node] === 0 || signals === SIGNALS_TO_STOP) {
				return false;
			}
		}
		rearmost = seg;
	}
	const before = rearmost && stepFrom(graph, rearmost.node, rearmost.entry);
	return fronts.some(
		(front) => front.node === before?.node && front.exit === before.entry,
	);
}

/**
 * why: the caller has already taken `removed` out of `state.routes`. It gets an
 * id of its own, because it may be part of a route whose rest keeps the old one.
 * `partOf` keeps that old id, so the rest cannot be cancelled while this holds.
 */
export function lockRoute(state: SimState, removed: Route): CommandResult {
	const route = { ...removed, id: `R${state.nextRouteId++}` };
	state.lockedRoutes.push({
		route,
		releaseAt: state.time + LOCK_S,
		partOf: removed.id,
	});
	return { ok: true, message: "Route cancelled and locked for two minutes." };
}

/** why: nothing is allocated while no route is locked, which is nearly always. */
export function releaseLocks(state: SimState): void {
	if (state.lockedRoutes.length === 0) return;
	state.lockedRoutes = state.lockedRoutes.filter(
		(lock) => state.time + 1e-9 < lock.releaseAt,
	);
}

export function isLocked(state: SimState, route: Route): boolean {
	return state.lockedRoutes.some((lock) => lock.route === route);
}

export function lockedAt(state: SimState, node: NodeId | null): boolean {
	return state.lockedRoutes.some((lock) =>
		lock.route.segs.some((seg) => seg.node === node),
	);
}

/** why: the lock's own rails and crossed diagonals, so a segment on either is held. */
export function lockedHolder(
	graph: RailGraph,
	state: SimState,
	seg: Seg,
): Route | undefined {
	if (state.lockedRoutes.length === 0) return undefined;
	const held = new Map<number, Route>();
	for (const { route } of state.lockedRoutes) {
		for (const s of route.segs) hold(graph, held, s, route);
	}
	return holderOf(graph, held, seg);
}

/** why: the same refusal as any held route, except when the holder is a lock, which says so. */
export function heldMessage(
	state: SimState,
	holder: Route | undefined,
	otherwise: string,
): string {
	return holder && isLocked(state, holder) ? LOCKED_MESSAGE : otherwise;
}
