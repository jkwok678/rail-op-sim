import { servicesInOrder } from "@rail-op-sim/shared";
import { type UseHotkeyDefinition, useHotkeys } from "@tanstack/react-hotkeys";
import { placement } from "#/editor/placement";
import { useServiceToolbar } from "#/hooks/useServiceToolbar";
import { loadDocument, saveDocument } from "#/lib/documentActions";
import { type EscapeAction, resolveEscape } from "#/lib/escape";
import {
	changeSpeed,
	chooseRouteKind,
	runOrPause,
	setAllAutoRoutes,
	toggleActionsDue,
	toggleCallOn,
	toggleLog,
	toggleRouteCancel,
} from "#/lib/operateActions";
import { liveShortcuts, type ShortcutGateState } from "#/lib/shortcutGates";
import { SHORTCUT_ORDER, SHORTCUTS, type ShortcutId } from "#/lib/shortcuts";
import { moveActionTo, nextIssueTarget, stepService } from "#/lib/timetableNav";
import { fitToView, goHome, zoomIn, zoomOut } from "#/lib/viewportActions";
import { useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { useReplacePromptStore } from "#/store/replace-prompt-store";
import { useSavesStore } from "#/store/saves-store";
import { useTimetableStore } from "#/store/timetable-store";
import { useWelcomeStore } from "#/store/welcome-store";

const applyEscape: Record<EscapeAction["type"], () => void> = {
	closeTrainMenu: () => useOperateStore.getState().closeTrainMenu(),
	abandonRoute: () => useOperateStore.getState().setRouteStart(null),
	disarmRouteCancel: () => useOperateStore.getState().setCancelArmed(false),
	cancelCellPick: () => useTimetableStore.getState().cancelCellPick(),
	dropPiece: () => useEditorStore.getState().setHeldPiece(null),
	cancelSection: () => {
		// why: the store action alone leaves the pixi highlight on screen.
		useEditorStore.getState().clearSectionSelection();
		placement.current?.clearSectionHighlight();
	},
	clearSelection: () => useEditorStore.getState().setSelectedElement(null),
	cancelDirection: () => useEditorStore.getState().setDirectionStart(null),
	stopPlacingPicture: () => useEditorStore.getState().setPictureToPlace(null),
	paletteBack: () => useEditorStore.getState().selectKind(null),
	resetTool: () => useEditorStore.getState().setTool("select"),
	none: () => {},
};

function runEscape(): void {
	const state = useEditorStore.getState();
	const timetable = useTimetableStore.getState();
	const operate = useOperateStore.getState();
	const action = resolveEscape({
		...state,
		timetableCellPick: timetable.pendingCellPick,
		operateRouteStart: operate.routeStart,
		operateCancelArmed: operate.cancelArmed,
		operateTrainMenuOpen: operate.trainMenu !== null,
		operateTrainDialogOpen:
			operate.trainDialog !== null || operate.lockPrompt !== null,
	});
	applyEscape[action.type]();
}

function stepSelectedService(direction: 1 | -1): void {
	const timetable = useTimetableStore.getState();
	const next = stepService(
		servicesInOrder(timetable.timetable.services, timetable.serviceOrder).map(
			({ service }) => service.ref,
		),
		timetable.selectedServiceRef,
		direction,
	);
	if (next) timetable.selectService(next);
}

function jumpToNextIssue(): void {
	const timetable = useTimetableStore.getState();
	const target = nextIssueTarget(
		timetable.issues,
		timetable.selectedServiceRef,
		timetable.selectedActionIndex,
	);
	if (!target) return;
	if (target.serviceRef && target.serviceRef !== timetable.selectedServiceRef) {
		timetable.selectService(target.serviceRef);
	}
	useTimetableStore.getState().selectAction(target.actionIndex);
}

function moveSelectedAction(direction: -1 | 1): void {
	const timetable = useTimetableStore.getState();
	const ref = timetable.selectedServiceRef;
	if (!ref) return;
	const service = timetable.timetable.services.find((item) => item.ref === ref);
	const to = moveActionTo(
		service?.actions.length ?? 0,
		timetable.selectedActionIndex,
		direction,
	);
	if (to === null || timetable.selectedActionIndex === null) return;
	timetable.moveAction(
		ref,
		timetable.selectedActionIndex,
		to,
		placement.current?.map ?? null,
	);
}

function stepHistory(direction: "undo" | "redo"): void {
	const controller = placement.current;
	if (inTimetable()) {
		useTimetableStore.getState()[direction](controller?.map ?? null);
	} else {
		controller?.[direction]();
	}
}

const inTimetable = (): boolean => useModeStore.getState().mode === "timetable";

const textSelected = (): boolean => Boolean(window.getSelection()?.toString());

function cut(): void {
	if (!inTimetable()) placement.current?.cutSelection();
	// why: someone cutting selected text did not mean the whole service.
	else if (!textSelected()) {
		useTimetableStore.getState().cutService(placement.current?.map ?? null);
	}
}

function copyUnlessTextSelected(): void {
	if (textSelected()) return;
	if (inTimetable()) useTimetableStore.getState().copyService();
	else placement.current?.copySelection();
}

function paste(): void {
	const controller = placement.current;
	if (inTimetable()) {
		useTimetableStore.getState().pasteService(controller?.map ?? null);
	} else controller?.paste();
}

function moveSelectedService(direction: -1 | 1): void {
	useTimetableStore
		.getState()
		.moveService(direction, placement.current?.map ?? null);
}

/** why: keys live in the registry, so badges and the overlay cannot disagree with what fires. */
const run: Record<ShortcutId, () => void> = {
	toolSelect: () => useEditorStore.getState().setTool("select"),
	toolAdd: () => useEditorStore.getState().setTool("add"),
	toolText: () => useEditorStore.getState().setTool("text"),
	toolLink: () => useEditorStore.getState().setTool("link"),
	toolSection: () => useEditorStore.getState().setTool("section"),
	toolDirection: () => useEditorStore.getState().setTool("direction"),
	toggleEraseMode: () => {
		const s = useEditorStore.getState();
		s.setDirectionMode(s.directionMode === "erase" ? "set" : "erase");
	},

	toggleGrid: () => useEditorStore.getState().toggleShowGrid(),
	toggleLinkHighlights: () => useEditorStore.getState().toggleLinkHighlights(),
	toggleDirections: () => useEditorStore.getState().toggleShowDirections(),
	toggleTrackInfo: () => useEditorStore.getState().toggleShowTrackInfo(),
	toggleTrainInfo: () => useEditorStore.getState().toggleShowTrainInfo(),
	toggleTrainTimetable: () =>
		useEditorStore.getState().toggleShowTrainTimetable(),

	modeRailway: () => useModeStore.getState().setMode("railway"),
	modeTimetable: () => useModeStore.getState().setMode("timetable"),
	modeOperate: () => useModeStore.getState().setMode("operate"),

	operateRunPause: runOrPause,
	operateSlower: () => changeSpeed(-1),
	operateFaster: () => changeSpeed(1),
	routeAuto: () => chooseRouteKind("auto"),
	routeAutoAll: setAllAutoRoutes,
	routePreferred: () => chooseRouteKind("preferred"),
	routeUnrestricted: () => chooseRouteKind("unrestricted"),
	routeCallOn: toggleCallOn,
	routeCancel: toggleRouteCancel,
	operateLog: toggleLog,
	operateActionsDue: toggleActionsDue,

	prevService: () => stepSelectedService(-1),
	nextService: () => stepSelectedService(1),
	nextIssue: jumpToNextIssue,
	moveActionUp: () => moveSelectedAction(-1),
	moveActionDown: () => moveSelectedAction(1),
	moveServiceUp: () => moveSelectedService(-1),
	moveServiceDown: () => moveSelectedService(1),

	zoomIn: () => zoomIn(placement.current?.viewport),
	zoomOut: () => zoomOut(placement.current?.viewport),
	fitToView: () => fitToView(placement.current),
	goHome: () => goHome(placement.current),
	setHome: () => placement.current?.setHome(),

	save: () => void saveDocument(),
	load: () => void loadDocument(),

	undo: () => stepHistory("undo"),
	redo: () => stepHistory("redo"),
	cut,
	copy: copyUnlessTextSelected,
	paste,
	deleteElement: () => placement.current?.deleteSelection(),
	deleteElementBackspace: () => placement.current?.deleteSelection(),

	help: () => useEditorStore.getState().toggleShortcuts(),
	escape: runEscape,

	// why: SectionEditPanel owns the values being applied, so this binding stays empty.
	applySection: () => {},
};

function useTimetableGateState() {
	const services = useTimetableStore((s) => s.timetable.services);
	const selectedServiceRef = useTimetableStore((s) => s.selectedServiceRef);
	const selectedActionIndex = useTimetableStore((s) => s.selectedActionIndex);
	const issues = useTimetableStore((s) => s.issues);
	const timetablePicking = useTimetableStore((s) => s.pendingCellPick !== null);
	const serviceToolbar = useServiceToolbar();
	const selectedActionCount =
		services.find((service) => service.ref === selectedServiceRef)?.actions
			.length ?? 0;
	const serviceRefs = services.map((service) => service.ref);
	return {
		timetableCanStep:
			stepService(serviceRefs, selectedServiceRef, 1) !== null ||
			stepService(serviceRefs, selectedServiceRef, -1) !== null,
		timetableCanMoveUp:
			moveActionTo(selectedActionCount, selectedActionIndex, -1) !== null,
		timetableCanMoveDown:
			moveActionTo(selectedActionCount, selectedActionIndex, 1) !== null,
		timetableCanNextIssue:
			nextIssueTarget(issues, selectedServiceRef, selectedActionIndex) !== null,
		timetableCanCopyService: serviceToolbar.canCopy,
		timetableCanPasteService: serviceToolbar.canPaste,
		timetableCanMoveServiceUp: serviceToolbar.canMoveUp,
		timetableCanMoveServiceDown: serviceToolbar.canMoveDown,
		timetablePicking,
	};
}

function useDocumentsLocked(): boolean {
	const replacePromptOpen = useReplacePromptStore((s) => s.open);
	const savesOpen = useSavesStore((s) => s.open);
	// why: Home can replace the documents too, and hides the map that a key would change.
	const homeOpen = useWelcomeStore((s) => s.open);
	return replacePromptOpen || savesOpen || homeOpen;
}

function useOperateGateState() {
	return {
		canCallOn: useOperateStore(
			(s) => s.view?.trains.some((t) => t.callingOnAllowed) ?? false,
		),
		trainDialogOpen: useOperateStore(
			(s) => s.trainDialog !== null || s.lockPrompt !== null,
		),
	};
}

function useSelectionGateState() {
	return {
		tool: useEditorStore((s) => s.tool),
		elementSelected: useEditorStore((s) => s.selectedElement !== null),
		areaSelected: useEditorStore((s) => s.selectedArea !== null),
		pieceHeld: useEditorStore((s) => s.heldPiece !== null),
	};
}

/**
 * why: `useHotkeys` re-syncs options every render, so subscribing to the
 * hovered track would re-render on every pointer move.
 */
function useShortcutGateState(): ShortcutGateState {
	const timetable = useTimetableGateState();
	const operate = useOperateGateState();
	const selection = useSelectionGateState();
	const mode = useModeStore((s) => s.mode);
	const railwayUndo = useEditorStore((s) => s.canUndo);
	const railwayRedo = useEditorStore((s) => s.canRedo);
	const timetableUndo = useTimetableStore((s) => s.history.past.length > 0);
	const timetableRedo = useTimetableStore((s) => s.history.future.length > 0);
	return {
		mode,
		...selection,
		canUndo: mode === "timetable" ? timetableUndo : railwayUndo,
		canRedo: mode === "timetable" ? timetableRedo : railwayRedo,
		railwayConnected: useEditorStore((s) => Boolean(s.trackStatus?.connected)),
		editDialogOpen: useEditorStore((s) =>
			Boolean(s.pendingText || s.pendingNameTarget),
		),
		shortcutsOpen: useEditorStore((s) => s.showShortcuts),
		...timetable,
		...operate,
		documentsLocked: useDocumentsLocked(),
	};
}

export function useEditorHotkeys(): void {
	const enabled = liveShortcuts(useShortcutGateState());

	// why: `useHotkeys` keys registrations by array index, so a missing row would re-register every row after it.
	const definitions: UseHotkeyDefinition[] = SHORTCUT_ORDER.map((id) => {
		const shortcut = SHORTCUTS[id];
		return {
			hotkey: shortcut.hotkey,
			callback: () => run[id](),
			options: {
				// why: defaults to false for Ctrl/Meta, so Mod+Z would undo a map edit while typing. Escape must still leave an input to cancel its gesture.
				ignoreInputs: id !== "escape",
				enabled: enabled[id],
				// why: while disabled in operate mode, Mod+S / Mod+O would otherwise open the browser's save and open dialogs.
				// why: the browser must still copy or cut text selected on the page.
				preventDefault:
					id === "save" || id === "load"
						? "always"
						: id !== "copy" && id !== "cut",
				meta: { name: shortcut.label, description: shortcut.label },
			},
		};
	});

	useHotkeys(definitions);
}
