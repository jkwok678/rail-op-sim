/**
 * why: approach locking, after RailOS. A route cancelled while a train is too
 * close to stop for it stays held for two minutes, so nothing else can use its
 * track and no points move under a train that runs on. A lock lives apart from
 * `state.routes`, so the signals never see it and none can clear along it.
 * Trains that run onto locked track change nothing: the lock holds its whole
 * time, and `releaseBehind`, `cancelOnWrongEntry` and `cancelFouledRoutes`
 * only look at `state.routes`.
 */

import type { NodeId, RailGraph, Seg } from "./graph";
import { hold, holderOf } from "./occupancy";
import type { CommandResult, Route, SimState } from "./types";

/** why: RailOS releases a locked route after two minutes of timetable time. */
const LOCK_S = 120;

export const LOCKED_MESSAGE =
	"That track is locked for two minutes after a route was cancelled.";

export const ALREADY_LOCKED_MESSAGE = "That route is already locked.";

/**
 * why: the caller has already taken `removed` out of `state.routes`. It gets an
 * id of its own, because it may be part of a route whose rest keeps the old one.
 */
export function lockRoute(state: SimState, removed: Route): CommandResult {
	const route = { ...removed, id: `R${state.nextRouteId++}` };
	state.lockedRoutes.push({ route, releaseAt: state.time + LOCK_S });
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
