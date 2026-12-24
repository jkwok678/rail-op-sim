import { recordOf } from "@rail-op-sim/shared";
import { SHORTCUT_ORDER, type ShortcutId } from "#/lib/shortcuts";
import type { Tool } from "#/store/editor-store";
import type { AppMode } from "#/store/mode-store";

export interface ShortcutGateState {
	mode: AppMode;
	tool: Tool;
	elementSelected: boolean;
	areaSelected: boolean;
	pieceHeld: boolean;
	/** why: of the document the mode edits, the railway or the timetable. */
	canUndo: boolean;
	canRedo: boolean;
	/** why: the direction tool stays dead until every link is joined and every portal paired. */
	railwayConnected: boolean;
	editDialogOpen: boolean;
	shortcutsOpen: boolean;
	timetableCanStep: boolean;
	timetableCanMoveUp: boolean;
	timetableCanMoveDown: boolean;
	timetableCanNextIssue: boolean;
	timetableCanCopyService: boolean;
	timetableCanPasteService: boolean;
	timetableCanMoveServiceUp: boolean;
	timetableCanMoveServiceDown: boolean;
	/** why: list keys stay out of a canvas cell-pick; Escape cancels that gesture. */
	timetablePicking: boolean;
	/** why: calling-on (§5.13) is offered only while some train can take it. */
	canCallOn?: boolean;
	operateDialogOpen?: boolean;
	/** why: a dialog that is saving or replacing the documents is open, so no key may change or reload them behind it. */
	documentsLocked?: boolean;
}

/** why: the map is read-only outside railway mode, so its keys die with the toolbar. */
function railwayExceptions(
	state: ShortcutGateState,
	overlayOpen: boolean,
): Partial<Record<ShortcutId, boolean>> {
	const editingRailway = state.mode === "railway";
	const toolsLive = !overlayOpen && editingRailway;
	// why: while a piece is held, Delete could mean the piece or the area it came from.
	const canDelete =
		toolsLive &&
		!state.pieceHeld &&
		(state.elementSelected || state.areaSelected);
	return {
		toolSelect: toolsLive,
		toolAdd: toolsLive,
		toolText: toolsLive,
		toolLink: toolsLive,
		toolSection: toolsLive,
		toolDirection: toolsLive && state.railwayConnected,
		deleteElement: canDelete,
		deleteElementBackspace: canDelete,
		setHome: toolsLive,
		toggleEraseMode: toolsLive && state.tool === "direction",
	};
}

/** why: one set of keys for the map and the timetable, so the mode decides which of them must have something to act on. */
function clipboardExceptions(
	state: ShortcutGateState,
	overlayOpen: boolean,
): Partial<Record<ShortcutId, boolean>> {
	const inTimetable = state.mode === "timetable";
	const live =
		!overlayOpen &&
		(inTimetable ? !state.timetablePicking : state.mode === "railway");
	const canCopy = inTimetable
		? state.timetableCanCopyService
		: state.areaSelected;
	return {
		cut: live && canCopy,
		copy: live && canCopy,
		paste: live && (!inTimetable || state.timetableCanPasteService),
	};
}

/** why: signalling keys live only while the operate panel is on screen. */
function operateExceptions(
	state: ShortcutGateState,
	overlayOpen: boolean,
): Partial<Record<ShortcutId, boolean>> {
	const operateLive = !overlayOpen && state.mode === "operate";
	return {
		operateRunPause: operateLive,
		operateSlower: operateLive,
		operateFaster: operateLive,
		routeAuto: operateLive,
		routeAutoAll: operateLive,
		routePreferred: operateLive,
		routeUnrestricted: operateLive,
		routeCallOn: operateLive && Boolean(state.canCallOn),
		routeCancel: operateLive,
		operateLog: operateLive,
		operateActionsDue: operateLive,
	};
}

/** why: list keys die during a cell-pick, where Escape is the cancel for that gesture. */
function timetableExceptions(
	state: ShortcutGateState,
	overlayOpen: boolean,
): Partial<Record<ShortcutId, boolean>> {
	const timetableLive =
		!overlayOpen && state.mode === "timetable" && !state.timetablePicking;
	return {
		prevService: timetableLive && state.timetableCanStep,
		nextService: timetableLive && state.timetableCanStep,
		nextIssue: timetableLive && state.timetableCanNextIssue,
		moveActionUp: timetableLive && state.timetableCanMoveUp,
		moveActionDown: timetableLive && state.timetableCanMoveDown,
		moveServiceUp: timetableLive && state.timetableCanMoveServiceUp,
		moveServiceDown: timetableLive && state.timetableCanMoveServiceDown,
	};
}

/**
 * why: mirrors the toolbar's disabled states, so a key cannot do what its
 * button refuses. Kept out of the hook so the rules test as a table.
 */
export function liveShortcuts(
	state: ShortcutGateState,
): Record<ShortcutId, boolean> {
	// why: `ignoreInputs` misses a tab to a button, and the shortcuts overlay has no input, so letters would reach the canvas behind it.
	const typingDialogOpen =
		state.editDialogOpen ||
		Boolean(state.operateDialogOpen || state.documentsLocked);
	const overlayOpen = typingDialogOpen || state.shortcutsOpen;
	const editing = state.mode !== "operate";
	// why: leaving a session throws it away. R and T sit among the signalling keys, so a slip would end it. The switcher's buttons remain the way out.
	const modeKeysLive = !overlayOpen && editing;

	const exceptions: Partial<Record<ShortcutId, boolean>> = {
		...railwayExceptions(state, overlayOpen),
		...clipboardExceptions(state, overlayOpen),
		...operateExceptions(state, overlayOpen),
		...timetableExceptions(state, overlayOpen),
		// why: a gated mode's key stays live. `setMode` refuses it and raises the switcher's notice; a dead key would do nothing.
		modeRailway: modeKeysLive,
		modeTimetable: modeKeysLive,
		modeOperate: !overlayOpen,
		// why: the key that opens the reference has to close it, so it cannot be gated on that overlay. Only the edit dialogs, where the user is typing, block it.
		help: !typingDialogOpen,
		// why: undo and load can take away the element a dialog is naming, and undo behind any overlay changes a map the author cannot see.
		undo: editing && state.canUndo && !overlayOpen,
		redo: editing && state.canRedo && !overlayOpen,
		// why: Escape has to work because an overlay is open. Save stays live behind every overlay and load behind the list of shortcuts, but not while operating: loading would swap the map under the worker session.
		escape: true,
		save: editing,
		load: editing && !typingDialogOpen,
	};

	return recordOf(SHORTCUT_ORDER, (id) => exceptions[id] ?? !overlayOpen);
}
