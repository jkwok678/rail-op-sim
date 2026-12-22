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

/** why: each part is drawn on its own, so one that has not changed is left alone. */
export interface RouteLayer {
	container: Container;
	drawSetRoutes(routes: SimView["routes"]): void;
	drawPendingRoute(route: SimView["pendingRoute"]): void;
	/** why: flashing hides and shows what is already drawn, which costs no drawing. */
	showPendingRoute(shown: boolean): void;
	/** why: the half-made route's start and via points, ringed until it is set. */
	drawMarks(marks: readonly Cell[]): void;
}

function strokePath(g: Graphics, points: Point[]): void {
	const [first, ...rest] = points;
	if (!first) return;
	g.moveTo(first.x, first.y);
	for (const p of rest) g.lineTo(p.x, p.y);
}

function strokeRoute(
	g: Graphics,
	route: NonNullable<SimView["pendingRoute"]>,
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

export function createRouteLayer(): RouteLayer {
	// why: its own group, so a route changing does not have the track rebuilt with it.
	const container = new Container({ isRenderGroup: true });
	container.label = "routes";
	const setRoutes = new Graphics({ label: "set routes" });
	const pending = new Graphics({ label: "pending route" });
	const rings = new Graphics({ label: "marks" });
	container.addChild(setRoutes, pending, rings);

	return {
		container,
		drawSetRoutes(routes) {
			setRoutes.clear();
			for (const route of routes) strokeRoute(setRoutes, route);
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
