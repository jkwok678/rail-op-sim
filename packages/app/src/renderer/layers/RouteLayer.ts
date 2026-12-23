import type { Cell, RouteKind, SimView } from "@rail-op-sim/shared";
import { Container, Graphics } from "pixi.js";
import { CELL_SIZE, gridToWorld } from "#/lib/grid";
import { joinedPaths, type Point } from "#/renderer/operateGeometry";

/** why: these are the colours RailOS draws for each route kind. */
const ROUTE_COLORS: Record<RouteKind, number> = {
	auto: 0x0ea5e9,
	preferred: 0x10b981,
	unrestricted: 0xef4444,
};
const ROUTE_ALPHA = 0.55;
const ROUTE_WIDTH = CELL_SIZE * 0.3;
/** why: one colour for every kind, so the start and via points read as clicks, not as a route. */
const MARK_COLOR = 0xf59e0b;
const MARK_RADIUS = CELL_SIZE * 0.35;
/** why: violet is none of the three route colours, so a lock is never read as a route. */
const LOCK_COLOR = 0x7c3aed;
/** why: a cross has no direction to get wrong and shows without colour, so it reads for colour-blind users. White under dark keeps it visible on light and dark maps. */
const LOCK_CROSS_INNER = 0x1e1b4b;
const LOCK_CROSS_OUTER = 0xffffff;
const LOCK_CROSS_HALF = CELL_SIZE * 0.2;

/** why: each part is drawn on its own, so one that has not changed is left alone. */
export interface RouteLayer {
	container: Container;
	drawSetRoutes(routes: SimView["routes"]): void;
	drawLockedRoutes(locks: SimView["lockedRoutes"]): void;
	drawPendingRoute(route: SimView["pendingRoute"]): void;
	/** why: flashing hides and shows what is already drawn, which costs no drawing. */
	showPendingRoute(shown: boolean): void;
	/** why: the half-made route's start and via points, ringed until it is set. */
	drawMarks(marks: readonly Cell[]): void;
}

export function strokePath(g: Graphics, points: Point[]): void {
	const [first, ...rest] = points;
	if (!first) return;
	g.moveTo(first.x, first.y);
	for (const p of rest) g.lineTo(p.x, p.y);
}

function strokeRoute(
	g: Graphics,
	route: { kind: RouteKind; segs: SimView["routes"][number]["segs"] },
): void {
	// why: a linked-track hop is two pieces with flat ends, so the band stops on the cell edge.
	for (const points of joinedPaths(route.segs)) {
		if (points.length < 2) continue;
		strokePath(g, points);
		g.stroke({
			width: ROUTE_WIDTH,
			color: ROUTE_COLORS[route.kind],
			alpha: ROUTE_ALPHA,
			cap: "butt",
			join: "round",
		});
	}
}

/** why: a violet band like a route, with a cross on each cell, so locked track differs in shape as well as colour. */
function strokeLock(g: Graphics, lock: SimView["lockedRoutes"][number]): void {
	for (const points of joinedPaths(lock.segs)) {
		if (points.length < 2) continue;
		strokePath(g, points);
		g.stroke({
			width: ROUTE_WIDTH,
			color: LOCK_COLOR,
			alpha: ROUTE_ALPHA,
			cap: "butt",
			join: "round",
		});
	}
	for (const { gx, gy } of lock.segs) {
		const { x, y } = gridToWorld(gx, gy);
		const h = LOCK_CROSS_HALF;
		for (const [color, width] of [
			[LOCK_CROSS_OUTER, CELL_SIZE * 0.14],
			[LOCK_CROSS_INNER, CELL_SIZE * 0.07],
		] as const) {
			g.moveTo(x - h, y - h).lineTo(x + h, y + h);
			g.moveTo(x - h, y + h).lineTo(x + h, y - h);
			g.stroke({ width, color, cap: "round" });
		}
	}
}

export function createRouteLayer(): RouteLayer {
	// why: its own group, so a route changing does not have the track rebuilt with it.
	const container = new Container({ isRenderGroup: true });
	container.label = "routes";
	const setRoutes = new Graphics({ label: "set routes" });
	const locked = new Graphics({ label: "locked routes" });
	const pending = new Graphics({ label: "pending route" });
	const rings = new Graphics({ label: "marks" });
	container.addChild(setRoutes, pending, locked, rings);

	return {
		container,
		drawSetRoutes(routes) {
			setRoutes.clear();
			for (const route of routes) strokeRoute(setRoutes, route);
		},
		drawLockedRoutes(locks) {
			locked.clear();
			for (const lock of locks) strokeLock(locked, lock);
		},
		drawPendingRoute(route) {
			pending.clear();
			if (route) strokeRoute(pending, route);
		},
		showPendingRoute(shown) {
			pending.visible = shown;
		},
		drawMarks(marks) {
			rings.clear();
			for (const mark of marks) {
				const centre = gridToWorld(mark.gx, mark.gy);
				rings.circle(centre.x, centre.y, MARK_RADIUS);
				rings.stroke({ width: CELL_SIZE * 0.12, color: MARK_COLOR });
			}
		},
	};
}
