import type { Cell, RouteKind } from "@rail-op-sim/shared";

/** why: pure, so the click rules test as a table without the panel or pixi. */

export interface OperateInputState {
	routeKind: RouteKind;
	cancelArmed: boolean;
	callOnArmed?: boolean;
	routeStart: Cell | null;
	/** why: tracks pinned since the start was chosen, so the route goes the way the signaller means. */
	routeVia: readonly Cell[];
}

export interface OperateClick {
	button: "left" | "right";
	cell: Cell;
	onPoints: boolean;
	/** why: a route cannot start on a level crossing, so a click there is free to lower or raise it. */
	onCrossing?: boolean;
	/** why: a click on track that cannot end a route pins it as a via point instead. */
	onTrack: boolean;
	/** why: signals, buffers and exits are where a route ends. */
	endsRoute: boolean;
	trainId?: number | null;
	screenX?: number;
	screenY?: number;
}

export type OperateIntent =
	| { type: "none" }
	| { type: "startRoute"; at: Cell; kind: RouteKind }
	| {
			type: "finishRoute";
			from: Cell;
			to: Cell;
			via: Cell[];
			kind: RouteKind;
	  }
	| { type: "addVia"; at: Cell }
	| { type: "abandonRoute" }
	| { type: "cancelRoute"; at: Cell }
	| { type: "callOn"; at: Cell }
	| { type: "togglePoints"; at: Cell }
	| { type: "toggleCrossing"; at: Cell }
	| {
			type: "openTrainMenu";
			trainId: number;
			screenX: number;
			screenY: number;
	  };

const sameCell = (a: Cell, b: Cell): boolean => a.gx === b.gx && a.gy === b.gy;

export function resolveOperateClick(
	state: OperateInputState,
	click: OperateClick,
): OperateIntent {
	if (click.button === "right") {
		if (state.cancelArmed) return { type: "cancelRoute", at: click.cell };
		if (state.routeStart) return { type: "abandonRoute" };
		if (click.trainId != null) {
			return {
				type: "openTrainMenu",
				trainId: click.trainId,
				screenX: click.screenX ?? 0,
				screenY: click.screenY ?? 0,
			};
		}
		return { type: "none" };
	}
	if (state.cancelArmed) return { type: "none" };
	if (state.callOnArmed) return { type: "callOn", at: click.cell };
	if (state.routeStart) return routeClick(state, state.routeStart, click);
	if (click.onPoints) return { type: "togglePoints", at: click.cell };
	if (click.onCrossing) return { type: "toggleCrossing", at: click.cell };
	return { type: "startRoute", at: click.cell, kind: state.routeKind };
}

/**
 * why: clicking the last via point again ends the route there, so an
 * unrestricted route can still end on plain track.
 */
function routeClick(
	state: OperateInputState,
	from: Cell,
	click: OperateClick,
): OperateIntent {
	const { cell } = click;
	if (sameCell(from, cell)) return { type: "abandonRoute" };
	const via = [...state.routeVia];
	const last = via.at(-1);
	const finish = (to: Cell, through: Cell[]): OperateIntent => ({
		type: "finishRoute",
		from,
		to,
		via: through,
		kind: state.routeKind,
	});
	if (last && sameCell(last, cell)) return finish(cell, via.slice(0, -1));
	if (click.endsRoute) return finish(cell, via);
	if (!click.onTrack || via.some((v) => sameCell(v, cell))) {
		return { type: "none" };
	}
	return { type: "addVia", at: cell };
}
