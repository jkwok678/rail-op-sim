import type { RouteKind, SimView } from "@rail-op-sim/shared";
import { Container, Graphics } from "pixi.js";
import { CELL_SIZE } from "#/lib/grid";
import { joinedPaths, type Point } from "#/renderer/operateGeometry";

/** why: these are the colours RailOS draws for each route kind. */
const ROUTE_COLORS: Record<RouteKind, number> = {
	auto: 0x0ea5e9,
	preferred: 0x10b981,
	unrestricted: 0xef4444,
};
const ROUTE_ALPHA = 0.55;
const ROUTE_WIDTH = CELL_SIZE * 0.3;

export interface RouteLayer {
	container: Container;
	sync(view: SimView | null, flashOn: boolean): void;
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
	container.addChild(g);

	return {
		container,
		sync(view, flashOn) {
			g.clear();
			if (!view) return;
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
