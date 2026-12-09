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

export interface RouteLayer {
	container: Container;
	/** why: `marks` are the half-made route's start and via points, ringed until it is set. */
	sync(view: SimView | null, flashOn: boolean, marks: readonly Cell[]): void;
}

function strokePath(g: Graphics, points: Point[]): void {
	const [first, ...rest] = points;
	if (!first) return;
	g.moveTo(first.x, first.y);
	for (const p of rest) g.lineTo(p.x, p.y);
}

export function createRouteLayer(): RouteLayer {
	const container = new Container();
	container.label = "routes";
	const g = new Graphics();
	const rings = new Graphics();
	container.addChild(g, rings);

	return {
		container,
		sync(view, flashOn, marks) {
			g.clear();
			rings.clear();
			if (!view) return;
			for (const mark of marks) {
				const centre = gridToWorld(mark.gx, mark.gy);
				rings.circle(centre.x, centre.y, MARK_RADIUS);
				rings.stroke({ width: CELL_SIZE * 0.12, color: MARK_COLOR });
			}
			const routes = [...view.routes];
			if (view.pendingRoute && flashOn) {
				routes.push({ id: "pending", ...view.pendingRoute });
			}
			for (const route of routes) {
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
		},
	};
}
