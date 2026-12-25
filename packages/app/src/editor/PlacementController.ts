import {
	type AreaValues,
	beginRecording,
	deserializeMap,
	endRecording,
	type FontInfo,
	getConnectivityReport,
	Map as Map_,
	redoEntries,
	type SerializedMap,
	serializeMap,
	type Text,
	type Turn,
	undoEntries,
} from "@rail-op-sim/shared";
import { Container } from "pixi.js";
import { EditHistory, type RefreshFlags } from "#/editor/EditHistory";
import { AddTool } from "#/editor/tools/AddTool";
import { CellPickTool } from "#/editor/tools/CellPickTool";
import { DirectionTool } from "#/editor/tools/DirectionTool";
import { LinkTool } from "#/editor/tools/LinkTool";
import { OperateTool } from "#/editor/tools/OperateTool";
import type { Piece } from "#/editor/tools/placePiece";
import { type SectionEdit, SectionTool } from "#/editor/tools/SectionTool";
import { type ElementEdit, SelectTool } from "#/editor/tools/SelectTool";
import { TextTool } from "#/editor/tools/TextTool";
import {
	type EditorTool,
	isDrag,
	PRIMARY_BUTTON,
	SECONDARY_BUTTON,
	type ToolContext,
	type ToolId,
	type ToolLayers,
	type ToolPointer,
	type ToolStores,
	type ToolTextures,
} from "#/editor/tools/Tool";
import { debugLog } from "#/lib/debugLogger";
import { buildHoveredExitInfo } from "#/lib/exitInfo";
import { failureText } from "#/lib/failureText";
import { worldToGrid } from "#/lib/grid";
import { buildHoveredTrackInfo } from "#/lib/trackInfo";
import { problemCells } from "#/lib/trackProblems";
import { buildHoveredTrainInfo, findTrainAt } from "#/lib/trainInfo";
import {
	FIT_PADDING,
	type FramingViewport,
	type ZoomableViewport,
} from "#/lib/viewportActions";
import { rectHomeView, type WorldRect } from "#/lib/worldRect";
import type { DirectionLayer } from "#/renderer/layers/DirectionLayer";
import type { ElementLayer } from "#/renderer/layers/ElementLayer";
import type { HeatmapLayer } from "#/renderer/layers/HeatmapLayer";
import type { LinkHighlightLayer } from "#/renderer/layers/LinkHighlightLayer";
import type { PictureLayer } from "#/renderer/layers/PictureLayer";
import type { TextLayer } from "#/renderer/layers/TextLayer";
import type { TrackColorLayer } from "#/renderer/layers/TrackColorLayer";
import type { TrackLayer } from "#/renderer/layers/TrackLayer";
import {
	type EditorState,
	isTrackInfoShown,
	type NameableKind,
	useEditorStore,
} from "#/store/editor-store";
import { type AppMode, type ModeState, useModeStore } from "#/store/mode-store";
import { type OperateState, useOperateStore } from "#/store/operate-store";
import { useTimetableStore } from "#/store/timetable-store";
import { placement } from "./placement";

/** why: image size 1 makes a neighbour step of ±1 match the integer grid the app stores. */
const UNIT_GRID = 1;

interface SubscribableStore<S> {
	getState(): S;
	subscribe(listener: (state: S, prev: S) => void): () => void;
}

export interface PlacementStores extends ToolStores {
	editor: SubscribableStore<EditorState>;
	operate: SubscribableStore<OperateState>;
	mode: SubscribableStore<ModeState>;
}

/** why: pointer geometry and the cursor are the only parts of the drawing surface this class uses. */
export interface PlacementSurface {
	readonly canvas: HTMLCanvasElement;
}

/** why: presses are classified against the pan, and the rest of the UI moves this same view. */
export interface PlacementViewport extends ZoomableViewport, FramingViewport {
	readonly isPanning: boolean;
	readonly isTouchGesture: boolean;
	centreOn(wx: number, wy: number): void;
	/** why: what `frame` would fit to the present view, or null when the window is too small to hold any. */
	visibleRect(padding: number): WorldRect | null;
}

const DEFAULT_STORES: PlacementStores = {
	editor: useEditorStore,
	timetable: useTimetableStore,
	operate: useOperateStore,
	mode: useModeStore,
};

export interface PlacementControllerOptions {
	app: PlacementSurface;
	world: Container;
	trackLayer: TrackLayer;
	elementLayer: ElementLayer;
	textLayer: TextLayer;
	pictureLayer: PictureLayer;
	linkHighlightLayer: LinkHighlightLayer;
	trackColorLayer: TrackColorLayer;
	heatmapLayer: HeatmapLayer;
	directionLayer: DirectionLayer;
	textures: ToolTextures;
	viewport: PlacementViewport;
	/** why: a test passes its own stores in place of the app's. */
	stores?: PlacementStores;
}

export type ClickTarget = "operate" | "cellPick" | "tool" | null;

/**
 * why: operate mode never edits the map, and outside railway mode the map is
 * a read-only backdrop — entering another mode already selects the idle tool,
 * and this is the backstop if one stays armed. A pending timetable cell pick
 * borrows a primary click ahead of the tool; a right-click stays the tool's
 * delete gesture.
 */
export function resolveClickTarget(
	mode: AppMode,
	button: number,
	cellPickPending: boolean,
): ClickTarget {
	if (mode === "operate") return "operate";
	const mapEditable = mode === "railway";
	if (button !== SECONDARY_BUTTON && cellPickPending) return "cellPick";
	return mapEditable ? "tool" : null;
}

/**
 * why: a tool receives the map, layers and commit through ToolContext, so this
 * class only classifies the pointer and never grows a per-tool branch.
 */
export class PlacementController {
	/** why: React does not read the layout; this object is the authority. */
	readonly map = new Map_();
	private readonly history = new EditHistory();
	readonly ghost = new Container();

	private readonly app: PlacementSurface;
	private readonly world: Container;
	private readonly layers: ToolLayers;
	private readonly heatmapLayer: HeatmapLayer;
	private readonly stores: PlacementStores;
	/**
	 * why: React reaches the viewport through {@link placement}, the same seam
	 * the dialogs use for the map, rather than a second singleton or a ref
	 * drilled out of usePixiApp.
	 */
	readonly viewport: PlacementViewport;

	private readonly addTool: AddTool;
	private readonly textTool: TextTool;
	private readonly sectionTool: SectionTool;
	private readonly selectTool: SelectTool;
	private readonly tools: Record<ToolId, EditorTool>;
	/** why: a pending timetable cell pick borrows the click ahead of the active tool. */
	private readonly cellPickTool: CellPickTool;
	/** why: operate mode hands over every click, because nothing there edits the map. */
	private readonly operateTool: OperateTool;

	private downPos: Pick<ToolPointer, "clientX" | "clientY" | "touch"> | null =
		null;
	private downWasPanning = false;
	/** why: cached from pointerdown so pointermove does not force a layout. */
	private downRect: DOMRect | null = null;

	private abort?: AbortController;
	private unsubStore?: () => void;
	private unsubOperate?: () => void;
	private unsubMode?: () => void;
	private lastPointer: { clientX: number; clientY: number } | null = null;

	constructor(opts: PlacementControllerOptions) {
		this.app = opts.app;
		this.world = opts.world;
		this.viewport = opts.viewport;
		this.stores = opts.stores ?? DEFAULT_STORES;
		this.heatmapLayer = opts.heatmapLayer;
		this.layers = {
			track: opts.trackLayer,
			element: opts.elementLayer,
			text: opts.textLayer,
			picture: opts.pictureLayer,
			linkHighlight: opts.linkHighlightLayer,
			trackColor: opts.trackColorLayer,
			direction: opts.directionLayer,
		};

		this.map.setImageSize(UNIT_GRID);

		this.ghost.label = "ghost";
		this.ghost.alpha = 0.5;
		this.ghost.visible = false;
		this.ghost.eventMode = "none";

		const ctx: ToolContext = {
			map: this.map,
			layers: this.layers,
			stores: this.stores,
			ghost: this.ghost,
			world: this.world,
			textures: opts.textures,
			commit: (label, refresh, fn) => this.commit(label, refresh, fn),
			publishTrackStatus: () => this.publishTrackStatus(),
			isPanning: () => this.viewport.isPanning,
			pointerCell: () =>
				this.lastPointer &&
				this.screenToGrid(this.lastPointer.clientX, this.lastPointer.clientY),
			setCursor: (cursor) => {
				this.app.canvas.style.cursor = cursor;
			},
		};
		this.addTool = new AddTool(ctx);
		this.textTool = new TextTool(ctx);
		this.sectionTool = new SectionTool(ctx);
		this.selectTool = new SelectTool(ctx);
		this.tools = {
			select: this.selectTool,
			add: this.addTool,
			text: this.textTool,
			link: new LinkTool(ctx),
			section: this.sectionTool,
			direction: new DirectionTool(ctx),
		};
		this.cellPickTool = new CellPickTool(ctx);
		this.operateTool = new OperateTool(ctx);

		placement.current = this;
		// why: the UI stays on "loading" until the first, empty, status arrives.
		this.publishTrackStatus();
		this.publishHistoryState();
	}

	private activeTool(): EditorTool {
		return this.tools[this.stores.editor.getState().tool];
	}

	/**
	 * why: the only place the UI reads map connectivity, so that stays out of
	 * React components and the SSR module graph.
	 */
	private publishTrackStatus(): void {
		const report = getConnectivityReport(this.map);
		const connected = report.connected;
		const editor = this.stores.editor.getState();

		editor.setTrackStatus({
			total: report.total,
			connected,
			complete: report.complete,
			dangling: report.dangling.length,
			unpairedLinked: report.unpairedLinked.length,
			unnamed: report.unnamed.length,
			undirected: report.undirected.length,
			brokenRoutes: report.brokenRoutes.length,
			issues: problemCells(report),
		});

		// why: the direction tool needs physically joined track. Names and preferred directions are not this gate.
		if (!connected && this.stores.editor.getState().tool === "direction") {
			editor.setTool("select");
		}

		// why: every map mutation lands here, and a rename can orphan services booked against the old name.
		this.stores.timetable.getState().revalidate(this.map);
	}

	private publishHistoryState(): void {
		this.stores.editor.getState().setHistoryState(this.history.getState());
	}

	/**
	 * why: a command is pushed only when something changed, so a refused edit
	 * (a platform the track cannot take, the first click of a pairing, a speed
	 * re-applied unchanged) stays off the stack. The window closes in `finally`
	 * because addTrack throws on a real conflict, and a window left open would
	 * swallow the next edit.
	 */
	private commit<T>(label: string, refresh: RefreshFlags, fn: () => T): T {
		beginRecording();
		try {
			return fn();
		} finally {
			const entries = endRecording();
			if (entries.length > 0) {
				this.history.push({ label, entries, refresh });
				this.publishHistoryState();
			}
		}
	}

	private applyRefresh(refresh: RefreshFlags): void {
		const { layers, map } = this;
		if (refresh.track) layers.track.sync(map);
		if (refresh.element) layers.element.sync(map);
		if (refresh.text) layers.text.sync(map);
		if (refresh.picture) layers.picture.sync(map);
		if (refresh.linkHighlight) {
			layers.linkHighlight.sync(map);
			layers.linkHighlight.syncSelection(map);
		}
		if (refresh.trackColor) layers.trackColor.sync(map);
		if (refresh.direction) layers.direction.sync(map);
		if (refresh.status) this.publishTrackStatus();
	}

	/**
	 * why: a half-made gesture may still name an element the undo or load is
	 * about to remove.
	 */
	private resetTools(): void {
		for (const tool of Object.values(this.tools)) this.resetTool(tool);
	}

	private resetTool(tool: EditorTool): void {
		tool.reset?.();
	}

	private leaveTool(tool: EditorTool): void {
		if (tool.deactivate) tool.deactivate();
		else tool.clear();
	}

	undo(): void {
		const command = this.history.undo();
		if (!command) return;
		this.resetTools();
		undoEntries(this.map, command.entries);
		this.applyRefresh(command.refresh);
		this.publishHistoryState();
		debugLog("placement", `undo — ${command.label}`);
	}

	redo(): void {
		const command = this.history.redo();
		if (!command) return;
		this.resetTools();
		redoEntries(this.map, command.entries);
		this.applyRefresh(command.refresh);
		this.publishHistoryState();
		debugLog("placement", `redo — ${command.label}`);
	}

	attach(): void {
		const { tool, selectedKind, selectedSubtype } =
			this.stores.editor.getState();
		debugLog(
			"placement",
			`attached — tool=${tool} kind=${selectedKind ?? "null"} subtype=${selectedSubtype ?? "null"}`,
		);

		const canvas = this.app.canvas;
		this.abort = new AbortController();
		const { signal } = this.abort;

		canvas.addEventListener("pointerdown", this.onPointerDown, { signal });
		canvas.addEventListener("pointerup", this.onPointerUp, { signal });
		canvas.addEventListener("pointermove", this.onPointerMove, { signal });
		canvas.addEventListener("pointerleave", this.onPointerLeave, { signal });
		canvas.addEventListener("pointercancel", this.onPointerCancel, { signal });
		// why: right-click is the delete gesture, and the native menu would swallow the release.
		canvas.addEventListener("contextmenu", (e) => e.preventDefault(), {
			signal,
		});

		this.unsubStore = this.stores.editor.subscribe((state, prevState) => {
			const toolChanged = state.tool !== prevState.tool;
			const highlightsChanged =
				state.showLinkHighlights !== prevState.showLinkHighlights;

			this.applyOverlayToggles(state, prevState);

			// why: the old tool goes first, or its teardown would undo an overlay the new one just showed.
			if (toolChanged) {
				this.leaveTool(this.tools[prevState.tool]);
				this.tools[state.tool].activate?.();
			}

			// why: every edit, undo, redo and load moves the revision, so no tool has to know about the heatmap.
			if (
				state.heatmap !== prevState.heatmap ||
				state.heatmapRedHigh !== prevState.heatmapRedHigh ||
				state.historyRevision !== prevState.historyRevision
			) {
				this.syncHeatmap(state, prevState.heatmap !== null);
			}

			for (const t of Object.values(this.tools)) {
				t.editorChanged?.(state, prevState);
			}

			if (
				(isTrackInfoShown(state) !== isTrackInfoShown(prevState) ||
					state.showTrainInfo !== prevState.showTrainInfo ||
					state.showTrainTimetable !== prevState.showTrainTimetable) &&
				this.lastPointer
			) {
				this.updateHoverTooltips(
					this.lastPointer.clientX,
					this.lastPointer.clientY,
				);
			}

			if (
				!toolChanged &&
				state.selectedSubtype === prevState.selectedSubtype &&
				state.selectedAspect === prevState.selectedAspect &&
				!highlightsChanged
			)
				return;

			this.applyCursor();
			this.activeTool().refresh?.();
		});

		this.unsubOperate = this.stores.operate.subscribe((state, prevState) => {
			const { showTrainInfo, showTrainTimetable } =
				this.stores.editor.getState();
			if (
				state.view !== prevState.view &&
				this.lastPointer &&
				(showTrainInfo || showTrainTimetable)
			) {
				this.updateHoverTooltips(
					this.lastPointer.clientX,
					this.lastPointer.clientY,
				);
			}
			if (
				state.view?.failures !== prevState.view?.failures &&
				this.lastPointer
			) {
				const { clientX, clientY } = this.lastPointer;
				this.updateFailureHoverTooltip(
					this.screenToGrid(clientX, clientY),
					clientX,
					clientY,
				);
			}
		});

		this.unsubMode = this.stores.mode.subscribe((state, prevState) => {
			if (state.mode === prevState.mode) return;
			// why: a press begun on an editable map must not finish on a read-only one.
			this.resetTools();
			if (state.mode !== "operate") {
				const editor = this.stores.editor.getState();
				editor.setHoveredTrainInfo(null);
				editor.setHoveredExitInfo(null);
				editor.setHoveredFailureInfo(null);
			}
		});

		this.applyCursor();
		this.activeTool().refresh?.();
	}

	/**
	 * why: an overlay stays up while the tool that works on it is active,
	 * whatever the toolbar toggle says.
	 */
	private applyOverlayToggles(state: EditorState, prev: EditorState): void {
		const { layers, map } = this;
		if (state.showLinkHighlights !== prev.showLinkHighlights) {
			if (state.showLinkHighlights) {
				layers.linkHighlight.sync(map);
				layers.linkHighlight.container.visible = true;
			} else if (state.tool !== "link") {
				layers.linkHighlight.container.visible = false;
			}
		}
		if (state.showDirections !== prev.showDirections) {
			if (state.showDirections) {
				layers.direction.sync(map);
				layers.direction.container.visible = true;
			} else if (state.tool !== "direction") {
				layers.direction.container.visible = false;
			}
		}
	}

	private syncHeatmap(
		{ heatmap, heatmapRedHigh }: EditorState,
		wasOn: boolean,
	): void {
		if (heatmap) this.heatmapLayer.draw(this.map, heatmap, heatmapRedHigh);
		else if (wasOn) this.heatmapLayer.clear();
		this.layers.trackColor.setCovered(heatmap !== null);
	}

	detach(): void {
		if (placement.current === this) {
			placement.current = null;
		}
		this.selectTool.dropPiece();
		this.abort?.abort();
		this.unsubStore?.();
		this.unsubOperate?.();
		this.unsubMode?.();
		this.app.canvas.style.cursor = "";
		this.ghost.destroy({ children: true });
	}

	refreshGhost(): void {
		this.addTool.invalidate();
		this.activeTool().refresh?.();
	}

	// why: an arrow keeps `this` when the canvas calls the field as a listener.
	private onPointerDown = (e: PointerEvent): void => {
		if (e.button !== PRIMARY_BUTTON && e.button !== SECONDARY_BUTTON) return;
		if (this.viewport.isTouchGesture) {
			this.yieldToTouch(e);
			return;
		}
		this.downPos = this.toPointer(e);
		this.downRect = this.app.canvas.getBoundingClientRect();
		this.downWasPanning = this.viewport.isPanning;
		// why: a drag armed here would edit a read-only map, or take a press a cell pick has borrowed.
		if (this.clickTarget(e.button) === this.activeTool()) {
			this.activeTool().pointerDown?.(this.toPointer(e));
		}
	};

	private onPointerUp = (e: PointerEvent): void => {
		if (e.button !== PRIMARY_BUTTON && e.button !== SECONDARY_BUTTON) return;

		const down = this.downPos;
		// why: downRect is cleared just below, and it still describes this gesture.
		const p = this.toPointer(e);
		this.downPos = null;
		this.downRect = null;
		const tool = this.activeTool();

		if (
			this.downWasPanning ||
			this.viewport.isPanning ||
			this.viewport.isTouchGesture ||
			!down
		) {
			debugLog(
				"placement",
				down
					? "pointerup ignored — was panning"
					: "pointerup ignored — no matching pointerdown on canvas",
			);
			tool.release?.(p, "cancelled");
			return;
		}

		const dragged = isDrag(down, e);
		if (tool.release?.(p, dragged ? "drag" : "click")) return;
		if (dragged) {
			debugLog(
				"placement",
				`pointerup ignored — drag distance (${(e.clientX - down.clientX).toFixed(1)}, ${(e.clientY - down.clientY).toFixed(1)}) > threshold`,
			);
			return;
		}

		const target = this.clickTarget(e.button);
		if (target) this.clickWith(target, e.button, p);
	};

	private clickWith(tool: EditorTool, button: number, p: ToolPointer): void {
		if (button === SECONDARY_BUTTON) tool.rightClick?.(p);
		else tool.click?.(p);
	}

	private clickTarget(button: number): EditorTool | null {
		const target = resolveClickTarget(
			this.stores.mode.getState().mode,
			button,
			this.stores.timetable.getState().pendingCellPick !== null,
		);
		switch (target) {
			case "operate":
				return this.operateTool;
			case "cellPick":
				return this.cellPickTool;
			case "tool":
				return this.activeTool();
			case null:
				return null;
		}
	}

	private onPointerMove = (e: PointerEvent): void => {
		if (this.viewport.isTouchGesture) {
			this.yieldToTouch(e);
			return;
		}
		if (this.downPos && e.buttons === 0) this.abandonPress(e);
		this.lastPointer = { clientX: e.clientX, clientY: e.clientY };
		const p = this.toPointer(e);
		const tool = this.activeTool();

		// why: a tooltip opened before the drag would hang frozen until the release.
		if (tool.pointerMove?.(p)) {
			this.clearHoverTooltips();
			return;
		}

		tool.preview?.(p);

		// why: track and train hover belong to the canvas, not the active tool, so they work in select and operate too.
		this.updateHoverTooltips(e.clientX, e.clientY, p.cell);
	};

	/** why: a button let go outside the canvas sends no pointerup here, and the tool would go on dragging when the pointer comes back. */
	private abandonPress(e: PointerEvent): void {
		this.activeTool().release?.(this.toPointer(e), "cancelled");
		this.downPos = null;
		this.downRect = null;
	}

	/** why: a touch that became a pan or pinch belongs to the map, so nothing under the fingers may click, preview or show a tooltip. */
	private yieldToTouch(e: PointerEvent): void {
		if (this.downPos) this.abandonPress(e);
		this.lastPointer = null;
		this.activeTool().clear();
		this.clearHoverTooltips();
	}

	private onPointerLeave = (): void => {
		this.lastPointer = null;
		this.activeTool().clear();
		this.clearHoverTooltips();
	};

	private onPointerCancel = (e: PointerEvent): void => {
		debugLog("placement", "pointercancel — clearing state");
		// why: an area drag survives clear(), and a finger that was taken away will never release it.
		if (e.pointerType === "touch") this.abandonPress(e);
		this.lastPointer = null;
		this.activeTool().clear();
		this.downPos = null;
		this.downRect = null;
		this.clearHoverTooltips();
	};

	private clearHoverTooltips(): void {
		const editor = this.stores.editor.getState();
		editor.setHoveredTrackInfo(null);
		editor.setHoveredTrainInfo(null);
		editor.setHoveredExitInfo(null);
		editor.setHoveredFailureInfo(null);
	}

	private findHoveredTrain(hoverCell: { gx: number; gy: number }) {
		if (this.stores.mode.getState().mode !== "operate") return null;
		const trains = this.stores.operate.getState().view?.trains ?? [];
		return findTrainAt(trains, hoverCell.gx, hoverCell.gy);
	}

	private updateTrainHoverTooltip(
		train: ReturnType<typeof findTrainAt>,
		clientX: number,
		clientY: number,
		showTrainInfo: boolean,
		showTrainTimetable: boolean,
	): void {
		const info = train
			? buildHoveredTrainInfo(train, clientX, clientY, {
					showBasic: showTrainInfo,
					showTimetable: showTrainTimetable,
					timetableRows: this.stores.operate.getState().timetables[train.id],
				})
			: null;
		this.stores.editor.getState().setHoveredTrainInfo(info);
	}

	/** why: an exit is where the next train appears, so hovering one answers what comes in next and when. */
	private updateExitHoverTooltip(
		hoverCell: { gx: number; gy: number },
		blockedByTrain: boolean,
		clientX: number,
		clientY: number,
	): boolean {
		const view = this.stores.operate.getState().view;
		const onExit =
			!blockedByTrain &&
			view !== null &&
			this.stores.mode.getState().mode === "operate" &&
			this.map.getTrackAt(hoverCell.gx, hoverCell.gy)?.data.kind === "exit";
		const info = onExit
			? buildHoveredExitInfo(view, hoverCell.gx, hoverCell.gy, clientX, clientY)
			: null;
		this.stores.editor.getState().setHoveredExitInfo(info);
		return info !== null;
	}

	/** why: shown whatever the tooltip settings say, as nothing else tells the player when the track will be back. */
	private updateFailureHoverTooltip(
		{ gx, gy }: { gx: number; gy: number },
		screenX: number,
		screenY: number,
	): void {
		const operating = this.stores.mode.getState().mode === "operate";
		const failures = this.stores.operate.getState().view?.failures ?? [];
		const failure = operating
			? failures.find((f) => f.gx === gx && f.gy === gy)
			: undefined;
		const editor = this.stores.editor.getState();
		if (!failure && !editor.hoveredFailureInfo) return;
		editor.setHoveredFailureInfo(
			failure ? { text: failureText(failure), screenX, screenY } : null,
		);
	}

	private updateTrackHoverTooltip(
		hoverCell: { gx: number; gy: number },
		blockedByTrain: boolean,
		clientX: number,
		clientY: number,
	): void {
		const track = blockedByTrain
			? null
			: this.map.getTrackAt(hoverCell.gx, hoverCell.gy);
		const info = track
			? buildHoveredTrackInfo(
					track,
					hoverCell.gx,
					hoverCell.gy,
					clientX,
					clientY,
				)
			: null;
		this.stores.editor.getState().setHoveredTrackInfo(info);
	}

	private updateHoverTooltips(
		clientX: number,
		clientY: number,
		cell?: { gx: number; gy: number },
	): void {
		const editor = this.stores.editor.getState();
		const { showTrainInfo, showTrainTimetable } = editor;
		const showTrackInfo = isTrackInfoShown(editor);
		const wantTrainHover = showTrainInfo || showTrainTimetable;
		const hoverCell = cell ?? this.screenToGrid(clientX, clientY);
		this.updateFailureHoverTooltip(hoverCell, clientX, clientY);
		if (!showTrackInfo && !wantTrainHover) return;

		const train = wantTrainHover ? this.findHoveredTrain(hoverCell) : null;
		if (wantTrainHover) {
			this.updateTrainHoverTooltip(
				train,
				clientX,
				clientY,
				showTrainInfo,
				showTrainTimetable,
			);
		}
		// why: the exit tooltip takes the spot the track tooltip would, as a train's does.
		const onExit = showTrainInfo
			? this.updateExitHoverTooltip(hoverCell, train !== null, clientX, clientY)
			: false;
		if (showTrackInfo) {
			this.updateTrackHoverTooltip(
				hoverCell,
				train !== null || onExit,
				clientX,
				clientY,
			);
		}
	}

	placeText(wx: number, wy: number, content: string, font: FontInfo): void {
		this.textTool.placeText(wx, wy, content, font);
	}

	getTextByLocation(tx: number, ty: number): Text | null {
		return this.textTool.getTextByLocation(tx, ty);
	}

	updateTextAt(tx: number, ty: number, content: string, font?: FontInfo): void {
		this.textTool.updateTextAt(tx, ty, content, font);
	}

	nameElementAt(
		gx: number,
		gy: number,
		content: string,
		kind: NameableKind,
	): void {
		this.textTool.nameElementAt(gx, gy, content, kind);
	}

	applySectionEdit(values: SectionEdit): void {
		this.sectionTool.applySectionEdit(values);
	}

	applyElementEdit(edit: ElementEdit): void {
		this.selectTool.applyEdit(edit);
	}

	cutSelection(): void {
		this.selectTool.pickUpArea("cut");
	}

	copySelection(): void {
		this.selectTool.pickUpArea("copy");
	}

	paste(): void {
		this.selectTool.paste();
	}

	turnSelection(turn: Turn): void {
		this.selectTool.turn(turn);
	}

	deleteSelection(): void {
		const { selectedArea, selectedElement } = this.stores.editor.getState();
		if (selectedArea) this.selectTool.deleteArea(selectedArea);
		else if (selectedElement) {
			this.addTool.deleteCell(selectedElement.gx, selectedElement.gy);
		}
	}

	fillSelection(piece: Piece): boolean {
		const { selectedArea } = this.stores.editor.getState();
		return selectedArea !== null && this.addTool.fillArea(selectedArea, piece);
	}

	setHome(): void {
		const view = this.viewport.visibleRect(FIT_PADDING);
		if (!view) return;
		this.commit("Set home view", {}, () =>
			this.map.setHome(rectHomeView(view)),
		);
	}

	applyAreaValues(values: AreaValues): void {
		this.selectTool.applyAreaValues(values);
	}

	allowBothDirections(): void {
		this.selectTool.allowBothDirections();
	}

	clearSectionHighlight(): void {
		this.sectionTool.clearSectionHighlight();
	}

	restoreSection(): void {
		this.sectionTool.restoreSection();
	}

	restoreAllDefaults(): void {
		this.sectionTool.restoreAllDefaults();
	}

	serialize(): SerializedMap {
		return serializeMap(this.map);
	}

	loadFromData(loaded: SerializedMap): void {
		// why: with any other step no piece finds its neighbour, and new railways used to be saved with one.
		const data = { ...loaded, imageSize: UNIT_GRID };
		// why: the schema checks shapes, not that the pieces fit together; a throwaway build first means a failure cannot follow clearAll and lose unsaved work.
		deserializeMap(data, new Map_());

		this.resetTools();
		this.map.clearAll();
		deserializeMap(data, this.map);

		const { layers, map } = this;
		// why: a sprite whose cell is gone from the loaded map would otherwise stay on screen.
		layers.track.clear();
		layers.element.clear();
		layers.text.clear();
		layers.track.sync(map);
		// why: no section is selected after a load, and a leftover tint would colour non-default speed and length.
		layers.trackColor.hide();
		layers.element.sync(map);
		layers.text.sync(map);
		layers.picture.sync(map);
		layers.linkHighlight.clearSectionHighlight();
		layers.linkHighlight.sync(map);
		layers.direction.sync(map);

		// why: the previous selections name elements this map does not have.
		const editor = this.stores.editor.getState();
		editor.clearSectionSelection();
		editor.setSelectedElement(null);
		// why: it may be a picture of the railway that has just gone.
		editor.setPictureToPlace(null);
		// why: clearAll is not invertible, and undoing would show a map the user never had on screen.
		this.history.clear();
		this.publishHistoryState();
		this.publishTrackStatus();
		debugLog(
			"placement",
			`loadFromData — ${this.map.getTotalTrack()} tracks restored`,
		);
	}

	private toPointer(e: PointerEvent): ToolPointer {
		const world = this.screenToWorld(e.clientX, e.clientY);
		return {
			button: e.button,
			clientX: e.clientX,
			clientY: e.clientY,
			touch: e.pointerType === "touch",
			world,
			cell: worldToGrid(world.x, world.y),
		};
	}

	/** why: text placement uses the unsnapped world point, not the nearest cell. */
	private screenToWorld(
		clientX: number,
		clientY: number,
	): { x: number; y: number } {
		const rect = this.downRect ?? this.app.canvas.getBoundingClientRect();
		const sx = clientX - rect.left;
		const sy = clientY - rect.top;
		return {
			x: (sx - this.world.position.x) / this.world.scale.x,
			y: (sy - this.world.position.y) / this.world.scale.y,
		};
	}

	private screenToGrid(
		clientX: number,
		clientY: number,
	): { gx: number; gy: number } {
		const { x, y } = this.screenToWorld(clientX, clientY);
		return worldToGrid(x, y);
	}

	private applyCursor(): void {
		this.app.canvas.style.cursor = this.activeTool().cursor();
	}
}
