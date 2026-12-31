import {
	type Cell,
	type MapArea,
	type PictureImage,
	SignalAspect,
	type SignalAspectValue,
	type TrackKind,
	type TrainTimetableEntry,
} from "@rail-op-sim/shared";
import { create } from "zustand";
import { debugLog } from "#/lib/debugLogger";
import {
	DEFAULT_DISPLAY_SETTINGS,
	type DisplaySettings,
	type HeatmapKind,
	rememberDisplaySettings,
} from "#/lib/displaySettings";
import { preloadFormat } from "#/lib/documentFile";
import type { MapFileFormat } from "#/lib/mapFile";
import type { PixelStep } from "#/lib/pixelStep";
import { DEFAULT_ZOOM } from "#/lib/zoomConstants";

export type Tool = "select" | "add" | "text" | "link" | "section" | "direction";

/** why: erase removes the directions the same gesture would have assigned, the way back from a mis-drawn route. */
export type DirectionMode = "set" | "erase";

/** why: what a click with the text tool adds. Both kinds can be moved and removed whichever is chosen. */
export type LabelKind = "text" | "picture";

export type ElementKind =
	| "namedLocation"
	| "concourse"
	| "parapet"
	| "platform"
	| "levelCrossing";

/** why: serialisable, with no pixi or model refs, so it can live in the store. */
export type PendingText =
	| { mode: "place"; x: number; y: number }
	| { mode: "edit"; tx: number; ty: number };

export type NameableKind =
	| "namedLocation"
	| "concourse"
	| "platform"
	| "bridgeUnderpass";

export type AddKind = TrackKind | ElementKind;

export type TrackInfo = {
	kindLabel: string;
	subtypeCode: string;
	mainSpeed: number;
	mainLength: number;
	/** why: null except on a switch, crossover or flyover. The main pair alone would read as the whole track. */
	secondarySpeed: number | null;
	secondaryLength: number | null;
	/** why: signals of one subtype differ only by aspect. Null for everything else. */
	aspectLabel: string | null;
};

/** why: serialisable, so the tooltip can read it without a pixi or model reference. */
export type HoveredTrackInfo = TrackInfo & {
	gx: number;
	gy: number;
	screenX: number;
	screenY: number;
};

/** why: a snapshot of the cell, republished after every map change, because React cannot see the map itself change. */
export type SelectedElement = {
	gx: number;
	gy: number;
	title: string;
	track:
		| (TrackInfo & {
				directionLabel: string;
				/** why: null for track that is not a signal. */
				aspect: number | null;
		  })
		| null;
	/** why: null for a piece that cannot have a name, so the panel offers none. */
	name: { kind: NameableKind; text: string } | null;
};

/** why: what the panel says about the piece; the piece itself is drawn and placed by the select tool. */
export type HeldPieceInfo = {
	/** why: a move takes the original away, and a copy leaves it. */
	moving: boolean;
	width: number;
	height: number;
	/** why: how many pieces placing it here would replace. */
	replaced: number;
};

/** why: serialisable, so the tooltip can read it without a pixi or model reference. */
export type HoveredTrainInfo = {
	headcode: string;
	description: string | null;
	statusLabel: string | null;
	next: string | null;
	signallerControl: boolean;
	reminder: string | null;
	randomDelayMins?: number;
	timetable: TrainTimetableEntry[] | null;
	screenX: number;
	screenY: number;
};

/** why: serialisable, so the tooltip can read it without a pixi or model reference. */
export type HoveredExitInfo = {
	/** why: null once no train is still to enter at this exit. */
	next: {
		headcode: string;
		description: string | null;
		statusLabel: string;
	} | null;
	screenX: number;
	screenY: number;
};

export type HoveredFailureInfo = {
	text: string;
	screenX: number;
	screenY: number;
};

export function isTrackKind(kind: AddKind): kind is TrackKind {
	const TRACK_KINDS: Set<string> = new Set([
		"straight",
		"directed",
		"curved",
		"linked",
		"exit",
		"buffer",
		"signal",
		"bridgeUnderpass",
		"switch",
		"crossover",
		"flyover",
	]);
	return TRACK_KINDS.has(kind);
}

export interface TrackStatus {
	total: number;
	/** why: the direction tool's gate. Joined links and paired portals, short of {@link complete}. */
	connected: boolean;
	/** why: connected, named, and directed with no broken route. Timetable and operate both require it. */
	complete: boolean;
	dangling: number;
	unpairedLinked: number;
	unnamed: number;
	undirected: number;
	brokenRoutes: number;
	/** why: in the order the status bar counts them, so it can take the user from one to the next. */
	issues: Cell[];
}

export interface EditorState extends DisplaySettings {
	tool: Tool;
	selectedKind: AddKind | null;
	selectedSubtype: string | null;
	/** why: only meaningful while the Add palette is on a signal. */
	selectedAspect: SignalAspectValue;

	pendingText: PendingText | null;
	pendingNameTarget: { gx: number; gy: number; kind: NameableKind } | null;

	labelKind: LabelKind;
	setLabelKind: (kind: LabelKind) => void;

	/** why: null stops the placing, so Escape and a tool change need not know the tool. */
	pictureToPlace: PictureImage | null;
	setPictureToPlace: (image: PictureImage | null) => void;

	/** why: null leaves text and pictures exactly where the pointer puts them. */
	pixelStep: PixelStep | null;
	setPixelStep: (step: PixelStep | null) => void;

	showLinkHighlights: boolean;

	/** why: remembered from the last load, so Cmd+S does not rewrite YAML as JSON. */
	saveFormat: MapFileFormat;

	/**
	 * why: `canUndo` and the labels often stay the same across commits, so
	 * autosave watches this to know the map changed.
	 */
	historyRevision: number;

	autosave: { lastSavedAt: number | null; error: boolean };

	/** why: in the store, not layout state, so the Escape cascade can see it and yield. */
	showShortcuts: boolean;

	/** why: only on while the section tool is, whose panel holds the buttons and the key. */
	heatmap: HeatmapKind | null;

	hoveredTrackInfo: HoveredTrackInfo | null;
	hoveredTrainInfo: HoveredTrainInfo | null;
	hoveredExitInfo: HoveredExitInfo | null;
	hoveredFailureInfo: HoveredFailureInfo | null;

	/**
	 * why: plain data pushed by the placement controller. Reaching into pixi
	 * from here would pull browser-only code into the SSR graph.
	 */
	trackStatus: TrackStatus | null;

	/**
	 * why: a mirror of the controller's undo stack. The controller owns the
	 * document; the store carries only what the toolbar renders.
	 */
	canUndo: boolean;
	canRedo: boolean;
	undoLabel: string | null;
	redoLabel: string | null;

	setTool: (tool: Tool) => void;
	selectKind: (kind: AddKind | null) => void;
	selectSubtype: (subtype: string | null) => void;
	setAspect: (aspect: SignalAspectValue) => void;
	setPendingText: (pending: PendingText | null) => void;
	setPendingNameTarget: (
		loc: { gx: number; gy: number; kind: NameableKind } | null,
	) => void;
	toggleLinkHighlights: () => void;
	toggleShowDirections: () => void;
	toggleShowTrackInfo: () => void;
	toggleShowTrainInfo: () => void;
	toggleShowTrainTimetable: () => void;
	toggleShowGrid: () => void;
	toggleShowLongServiceRefs: () => void;
	toggleFlashWarnings: () => void;
	toggleWarningSound: () => void;
	toggleHeatmapRedHigh: () => void;
	toggleHeatmap: (kind: HeatmapKind) => void;
	toggleSignalsOnRight: () => void;
	setSaveFormat: (format: MapFileFormat) => void;
	toggleShortcuts: () => void;
	setShortcuts: (open: boolean) => void;
	setAutosave: (autosave: {
		lastSavedAt: number | null;
		error: boolean;
	}) => void;
	setHoveredTrackInfo: (info: HoveredTrackInfo | null) => void;
	setHoveredTrainInfo: (info: HoveredTrainInfo | null) => void;
	setHoveredExitInfo: (info: HoveredExitInfo | null) => void;
	setHoveredFailureInfo: (info: HoveredFailureInfo | null) => void;
	setTrackStatus: (status: TrackStatus | null) => void;
	setHistoryState: (state: {
		canUndo: boolean;
		canRedo: boolean;
		undoLabel: string | null;
		redoLabel: string | null;
	}) => void;

	zoom: number;
	setZoom: (z: number) => void;

	/** why: anchored panels read this so they follow the toolbar as it is dragged. */
	toolbarPos: { x: number; y: number };
	setToolbarPos: (pos: { x: number; y: number }) => void;

	sectionStart: { gx: number; gy: number } | null;
	sectionEnd: { gx: number; gy: number } | null;
	sectionTracks: { gx: number; gy: number }[];
	setSectionStart: (loc: { gx: number; gy: number } | null) => void;
	setSectionEnd: (
		loc: { gx: number; gy: number } | null,
		tracks: { gx: number; gy: number }[],
	) => void;
	setSectionTracks: (tracks: { gx: number; gy: number }[]) => void;
	clearSectionSelection: () => void;

	selectedElement: SelectedElement | null;
	setSelectedElement: (element: SelectedElement | null) => void;

	selectedArea: MapArea | null;
	setSelectedArea: (area: MapArea | null) => void;

	/** why: null drops the piece, so Escape and a tool change need not know the tool that holds it. */
	heldPiece: HeldPieceInfo | null;
	setHeldPiece: (held: HeldPieceInfo | null) => void;

	directionStart: { gx: number; gy: number } | null;
	setDirectionStart: (loc: { gx: number; gy: number } | null) => void;

	directionHint: string | null;
	setDirectionHint: (hint: string | null) => void;

	directionMode: DirectionMode;
	setDirectionMode: (mode: DirectionMode) => void;
}

type TrackInfoSwitches = Pick<EditorState, "showTrackInfo" | "heatmap">;

/** why: colour alone does not work for everyone, so a heatmap brings the numbers with it whatever the setting says. */
export const isTrackInfoShown = (s: TrackInfoSwitches): boolean =>
	s.showTrackInfo || s.heatmap !== null;

const withTrackInfoSwitches = (
	s: EditorState,
	{
		showTrackInfo = s.showTrackInfo,
		heatmap = s.heatmap,
	}: Partial<TrackInfoSwitches>,
) => ({
	showTrackInfo,
	heatmap,
	hoveredTrackInfo: isTrackInfoShown({ showTrackInfo, heatmap })
		? s.hoveredTrackInfo
		: null,
});

export const useEditorStore = create<EditorState>((set) => ({
	tool: "select",
	selectedKind: null,
	selectedSubtype: null,
	selectedAspect: SignalAspect.FOUR_ASPECT,
	pendingText: null,
	pendingNameTarget: null,
	labelKind: "text",
	pictureToPlace: null,
	pixelStep: null,
	showLinkHighlights: false,
	...DEFAULT_DISPLAY_SETTINGS,
	saveFormat: "json",
	autosave: { lastSavedAt: null, error: false },
	showShortcuts: false,
	heatmap: null,
	hoveredTrackInfo: null,
	hoveredTrainInfo: null,
	hoveredExitInfo: null,
	hoveredFailureInfo: null,
	trackStatus: null,
	historyRevision: 0,
	canUndo: false,
	canRedo: false,
	undoLabel: null,
	redoLabel: null,
	zoom: DEFAULT_ZOOM,
	toolbarPos: { x: 16, y: 16 },
	sectionStart: null,
	sectionEnd: null,
	sectionTracks: [],
	selectedElement: null,
	selectedArea: null,
	heldPiece: null,
	directionStart: null,
	directionHint: null,
	directionMode: "set",

	setTool: (tool) => {
		debugLog("store", `setTool: ${tool}`);
		// why: a half-made gesture, an open dialog, or a section panel would swallow clicks meant for the new tool.
		set((s) => ({
			tool,
			...withTrackInfoSwitches(s, tool === "section" ? {} : { heatmap: null }),
			pendingNameTarget: null,
			pendingText: null,
			sectionStart: null,
			sectionEnd: null,
			sectionTracks: [],
			selectedElement: null,
			selectedArea: null,
			heldPiece: null,
			labelKind: "text",
			pictureToPlace: null,
			directionStart: null,
			directionHint: null,
			// why: erase is destructive and should not still be armed when the direction tool is picked up again.
			directionMode: "set",
			// why: the Add palette's selection survives a trip away, so returning resumes with the same piece.
			...(tool === "add" ? {} : { selectedKind: null, selectedSubtype: null }),
		}));
	},

	selectKind: (kind) => {
		debugLog("store", `selectKind: ${kind ?? "null"}`);
		set({
			selectedKind: kind,
			selectedSubtype: null,
			selectedAspect: SignalAspect.FOUR_ASPECT,
		});
	},

	selectSubtype: (subtype) => {
		debugLog("store", `selectSubtype: ${subtype ?? "null"}`);
		set({ selectedSubtype: subtype });
	},

	setAspect: (aspect) => {
		debugLog("store", `setAspect: ${aspect}`);
		set({ selectedAspect: aspect });
	},

	setPendingText: (pending) => {
		debugLog(
			"store",
			`setPendingText: ${
				pending
					? pending.mode === "place"
						? `place(${pending.x.toFixed(1)},${pending.y.toFixed(1)})`
						: `edit(${pending.tx},${pending.ty})`
					: "null"
			}`,
		);
		set({ pendingText: pending });
	},

	setLabelKind: (kind) => set({ labelKind: kind, pictureToPlace: null }),
	setPictureToPlace: (image) => set({ pictureToPlace: image }),
	setPixelStep: (step) => set({ pixelStep: step }),

	setPendingNameTarget: (loc) => {
		debugLog(
			"store",
			`setPendingNameTarget: ${loc ? `(${loc.gx},${loc.gy},${loc.kind})` : "null"}`,
		);
		set({ pendingNameTarget: loc });
	},

	toggleLinkHighlights: () =>
		set((s) => ({ showLinkHighlights: !s.showLinkHighlights })),
	toggleShowDirections: () =>
		set((s) => ({ showDirections: !s.showDirections })),
	toggleShowTrackInfo: () =>
		set((s) => withTrackInfoSwitches(s, { showTrackInfo: !s.showTrackInfo })),
	toggleShowTrainInfo: () =>
		set((s) => {
			const next = !s.showTrainInfo;
			return {
				showTrainInfo: next,
				hoveredTrainInfo:
					!next && !s.showTrainTimetable ? null : s.hoveredTrainInfo,
				hoveredExitInfo: next ? s.hoveredExitInfo : null,
			};
		}),
	toggleShowTrainTimetable: () =>
		set((s) => {
			const next = !s.showTrainTimetable;
			return {
				showTrainTimetable: next,
				hoveredTrainInfo: !next && !s.showTrainInfo ? null : s.hoveredTrainInfo,
			};
		}),
	toggleShowGrid: () => set((s) => ({ showGrid: !s.showGrid })),
	toggleShowLongServiceRefs: () =>
		set((s) => ({ showLongServiceRefs: !s.showLongServiceRefs })),
	toggleFlashWarnings: () => set((s) => ({ flashWarnings: !s.flashWarnings })),
	toggleWarningSound: () => set((s) => ({ warningSound: !s.warningSound })),
	toggleHeatmapRedHigh: () =>
		set((s) => ({ heatmapRedHigh: !s.heatmapRedHigh })),
	toggleHeatmap: (kind) => {
		debugLog("store", `toggleHeatmap: ${kind}`);
		set((s) =>
			withTrackInfoSwitches(s, { heatmap: s.heatmap === kind ? null : kind }),
		);
	},
	toggleSignalsOnRight: () =>
		set((s) => ({ signalsOnRight: !s.signalsOnRight })),
	setSaveFormat: (format) => {
		debugLog("store", `setSaveFormat: ${format}`);
		preloadFormat(format);
		set({ saveFormat: format });
	},
	setAutosave: (autosave) => set({ autosave }),
	toggleShortcuts: () => set((s) => ({ showShortcuts: !s.showShortcuts })),
	setShortcuts: (open) => set({ showShortcuts: open }),
	// why: every pointer move clears what it is not over, and setting the same value again would still wake each subscriber.
	setHoveredTrackInfo: (info) =>
		set((s) => (s.hoveredTrackInfo === info ? s : { hoveredTrackInfo: info })),
	setHoveredTrainInfo: (info) =>
		set((s) => (s.hoveredTrainInfo === info ? s : { hoveredTrainInfo: info })),
	setHoveredExitInfo: (info) =>
		set((s) => (s.hoveredExitInfo === info ? s : { hoveredExitInfo: info })),
	setHoveredFailureInfo: (info) =>
		set((s) =>
			s.hoveredFailureInfo === info ? s : { hoveredFailureInfo: info },
		),
	setTrackStatus: (status) => set({ trackStatus: status }),
	setHistoryState: (state) =>
		set((s) => ({ ...state, historyRevision: s.historyRevision + 1 })),
	setZoom: (z) => set({ zoom: z }),
	setToolbarPos: (pos) => set({ toolbarPos: pos }),

	setSectionStart: (loc) => {
		debugLog(
			"store",
			`setSectionStart: ${loc ? `(${loc.gx},${loc.gy})` : "null"}`,
		);
		set({ sectionStart: loc, sectionEnd: null, sectionTracks: [] });
	},

	setSectionEnd: (loc, tracks) => {
		debugLog(
			"store",
			`setSectionEnd: ${loc ? `(${loc.gx},${loc.gy})` : "null"} tracks=${tracks.length}`,
		);
		set({ sectionEnd: loc, sectionTracks: tracks });
	},

	setSectionTracks: (tracks) => {
		set({ sectionTracks: tracks });
	},

	clearSectionSelection: () => {
		debugLog("store", "clearSectionSelection");
		set({ sectionStart: null, sectionEnd: null, sectionTracks: [] });
	},

	setSelectedElement: (element) => {
		debugLog(
			"store",
			`setSelectedElement: ${element ? `(${element.gx},${element.gy})` : "null"}`,
		);
		// why: the two share a panel and the Delete key. A click on empty ground clears both.
		set({ selectedElement: element, selectedArea: null });
	},

	setSelectedArea: (area) =>
		// why: undo and redo clear the area, and must leave a selected element alone.
		set(
			area
				? { selectedArea: area, selectedElement: null }
				: { selectedArea: null },
		),

	setHeldPiece: (held) =>
		// why: the held piece uses the same corner as the panel of a selected element.
		set(
			held ? { heldPiece: held, selectedElement: null } : { heldPiece: null },
		),

	setDirectionStart: (loc) => {
		debugLog(
			"store",
			`setDirectionStart: ${loc ? `(${loc.gx},${loc.gy})` : "null"}`,
		);
		// why: clearing the start ends the gesture, so its hint goes with it.
		set({ directionStart: loc, ...(loc ? {} : { directionHint: null }) });
	},

	setDirectionHint: (hint) => {
		debugLog("store", `setDirectionHint: ${hint ?? "null"}`);
		set({ directionHint: hint });
	},

	setDirectionMode: (mode) => {
		debugLog("store", `setDirectionMode: ${mode}`);
		// why: a pending start belongs to the gesture being abandoned. Changing what the second click does mid-gesture would surprise.
		set({ directionMode: mode, directionStart: null, directionHint: null });
	},
}));

rememberDisplaySettings(useEditorStore);
