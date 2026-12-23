import type { MapArea } from "@rail-op-sim/shared";
import type {
	AddKind,
	HeldPieceInfo,
	PendingText,
	Tool,
} from "#/store/editor-store";

/**
 * why: one binding, not a handler per panel. Competing listeners would answer
 * in mount order. Pure, so that order is testable without the store or pixi.
 */
export type EscapeAction =
	| { type: "none" }
	| { type: "closeTrainMenu" }
	| { type: "cancelCellPick" }
	| { type: "abandonRoute" }
	| { type: "disarmRouteCancel" }
	| { type: "dropPiece" }
	| { type: "cancelSection" }
	| { type: "clearSelection" }
	| { type: "cancelDirection" }
	| { type: "stopPlacingPicture" }
	| { type: "paletteBack" }
	| { type: "resetTool" };

export interface EscapeContext {
	tool: Tool;
	selectedKind: AddKind | null;
	pendingText: PendingText | null;
	pendingNameTarget: unknown | null;
	showShortcuts: boolean;
	sectionStart: { gx: number; gy: number } | null;
	selectedElement: { gx: number; gy: number } | null;
	selectedArea: MapArea | null;
	heldPiece: HeldPieceInfo | null;
	pictureToPlace: unknown | null;
	directionStart: { gx: number; gy: number } | null;
	timetableCellPick: unknown | null;
	operateRouteStart?: unknown | null;
	operateCancelArmed?: boolean;
	operateTrainMenuOpen?: boolean;
	operateTrainDialogOpen?: boolean;
}

/**
 * why: an open dialog yields. Radix already dismisses it, and cancelling the
 * tool underneath would undo work the user never meant to touch.
 */
export function resolveEscape(ctx: EscapeContext): EscapeAction {
	if (
		ctx.pendingText ||
		ctx.pendingNameTarget ||
		ctx.showShortcuts ||
		ctx.operateTrainDialogOpen
	) {
		return { type: "none" };
	}
	if (ctx.operateTrainMenuOpen) return { type: "closeTrainMenu" };
	// why: a pick-on-map is the innermost waiter; Escape is the way out without a harmless click.
	if (ctx.timetableCellPick) return { type: "cancelCellPick" };
	if (ctx.operateRouteStart) return { type: "abandonRoute" };
	if (ctx.operateCancelArmed) return { type: "disarmRouteCancel" };
	// why: before the selection, which stays for another try.
	if (ctx.heldPiece) return { type: "dropPiece" };
	if (ctx.pictureToPlace) return { type: "stopPlacingPicture" };
	if (ctx.sectionStart) return { type: "cancelSection" };
	if (ctx.selectedElement || ctx.selectedArea) {
		return { type: "clearSelection" };
	}
	if (ctx.directionStart) return { type: "cancelDirection" };
	// why: leaving a mode is the switcher's job, so Escape never does it. In timetable mode the tool is pinned to Select and the cascade ends here.
	if (ctx.tool === "add" && ctx.selectedKind) return { type: "paletteBack" };
	if (ctx.tool !== "select") return { type: "resetTool" };
	return { type: "none" };
}
