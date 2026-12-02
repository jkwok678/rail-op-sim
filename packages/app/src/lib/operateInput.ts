import type { Cell, RouteKind } from "@rail-op-sim/shared";

/** why: pure, so the click rules test as a table without the panel or pixi. */

export interface OperateInputState {
	routeKind: RouteKind;
	cancelArmed: boolean;
	callOnArmed?: boolean;
	routeStart: Cell | null;
}

export interface OperateClick {
	button: "left" | "right";
	cell: Cell;
	onPoints: boolean;
	trainId?: number | null;
	screenX?: number;
	screenY?: number;
}

export type OperateIntent =
	| { type: "none" }
	| { type: "startRoute"; at: Cell; kind: RouteKind }
	| { type: "finishRoute"; from: Cell; to: Cell; kind: RouteKind }
	| { type: "abandonRoute" }
	| { type: "cancelRoute"; at: Cell }
	| { type: "callOn"; at: Cell }
	| { type: "togglePoints"; at: Cell }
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
	if (state.routeStart) {
		if (sameCell(state.routeStart, click.cell)) return { type: "abandonRoute" };
		return {
			type: "finishRoute",
			from: state.routeStart,
			to: click.cell,
			kind: state.routeKind,
		};
	}
	if (click.onPoints) return { type: "togglePoints", at: click.cell };
	return { type: "startRoute", at: click.cell, kind: state.routeKind };
}
