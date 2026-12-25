import type { Map as Map_ } from "@rail-op-sim/shared";
import type { Container } from "pixi.js";
import type { RefreshFlags } from "#/editor/EditHistory";
import type { DirectionLayer } from "#/renderer/layers/DirectionLayer";
import type { ElementLayer } from "#/renderer/layers/ElementLayer";
import type { LinkHighlightLayer } from "#/renderer/layers/LinkHighlightLayer";
import type { PictureLayer } from "#/renderer/layers/PictureLayer";
import type { TextLayer } from "#/renderer/layers/TextLayer";
import type { TrackColorLayer } from "#/renderer/layers/TrackColorLayer";
import type { TrackLayer } from "#/renderer/layers/TrackLayer";
import type { TextureCache } from "#/renderer/textureCache";
import type { EditorState, Tool as ToolId } from "#/store/editor-store";
import type { ModeState } from "#/store/mode-store";
import type { OperateState } from "#/store/operate-store";
import type { TimetableState } from "#/store/timetable-store";

export type { ToolId };

export const PRIMARY_BUTTON = 0;
export const SECONDARY_BUTTON = 2;

/** why: integer grid coordinates, with y increasing upward. */
export interface GridCell {
	gx: number;
	gy: number;
}

/**
 * why: the controller has already resolved the canvas, the viewport transform
 * and the cached bounding rect, so a tool never has to.
 */
export interface ToolPointer {
	button: number;
	clientX: number;
	clientY: number;
	/** why: a finger wobbles more than a mouse, so it needs longer travel to count as a drag. */
	touch?: boolean;
	cell: GridCell;
	/** why: unsnapped world position, which text placement needs. */
	world: { x: number; y: number };
}

/**
 * why: the controller classifies a press before any click handling — `"cancelled"`
 * for a pan or a release with no matching press, `"drag"` past the drag
 * threshold, and `"click"` otherwise.
 */
export type ReleaseKind = "cancelled" | "drag" | "click";

// why: CSS pixels; travel below this is still a click.
const DRAG_THRESHOLD = 3;
const TOUCH_DRAG_THRESHOLD = 10;

type ScreenPoint = Pick<ToolPointer, "clientX" | "clientY" | "touch">;

export function isDrag(from: ScreenPoint, to: ScreenPoint): boolean {
	const threshold = from.touch ? TOUCH_DRAG_THRESHOLD : DRAG_THRESHOLD;
	return (
		Math.abs(to.clientX - from.clientX) > threshold ||
		Math.abs(to.clientY - from.clientY) > threshold
	);
}

/** why: a tool only reads the store, which is what makes a fake trivial. */
export interface StoreReader<S> {
	getState(): S;
}

/** why: passed in rather than imported, so a test can supply its own stores. */
export interface ToolStores {
	editor: StoreReader<EditorState>;
	timetable: StoreReader<TimetableState>;
	operate: StoreReader<OperateState>;
	mode: StoreReader<ModeState>;
}

/** why: a tool only stamps a texture; the theme and its bakes stay on the cache. */
export type ToolTextures = Pick<TextureCache, "get" | "getColored" | "getFile">;

export interface ToolLayers {
	track: TrackLayer;
	element: ElementLayer;
	text: TextLayer;
	picture: PictureLayer;
	linkHighlight: LinkHighlightLayer;
	trackColor: TrackColorLayer;
	direction: DirectionLayer;
}

/**
 * why: the controller owns the map, layers and stores; a tool reaches them
 * only through this object, which is what a test builds with a plain map.
 */
export interface ToolContext {
	readonly map: Map_;
	readonly layers: ToolLayers;
	readonly stores: ToolStores;
	/** why: world space, so the ghost pans and zooms with the map. */
	readonly ghost: Container;
	/** why: a tool adds an overlay of its own here, on top of all the layers. */
	readonly world: Container;
	readonly textures: ToolTextures;
	/**
	 * why: recorded only when `fn` changed something. See
	 * {@link PlacementController} for the rule.
	 */
	commit<T>(label: string, refresh: RefreshFlags, fn: () => T): T;
	publishTrackStatus(): void;
	/** why: a press during a pan belongs to the pan, not the tool. */
	isPanning(): boolean;
	/** why: keys and view changes come with no pointer event. Null while the pointer is off the map. */
	pointerCell(): GridCell | null;
	setCursor(cursor: string): void;
}

/**
 * why: the controller routes input to the active tool and holds no per-tool
 * branch, so a new tool is a file that implements this. Every hook but
 * {@link cursor} and {@link clear} is optional.
 */
export interface EditorTool {
	/**
	 * why: applied when the tool or the palette selection changes. A cursor
	 * that depends on what is under the pointer is set from {@link preview}
	 * with {@link ToolContext.setCursor}.
	 */
	cursor(): string;

	activate?(): void;
	/**
	 * why: drop this tool's gesture and overlays before the next tool shows
	 * its own. Defaults to {@link clear} when left out.
	 */
	deactivate?(): void;

	pointerDown?(p: ToolPointer): void;
	/**
	 * why: returning true means the tool holds the pointer, and the controller
	 * then skips hover previews and tooltips.
	 */
	pointerMove?(p: ToolPointer): boolean;
	/**
	 * why: every release reaches this before it is treated as a click. Return
	 * true to consume it, so no click handler runs.
	 */
	release?(p: ToolPointer, kind: ReleaseKind): boolean;
	click?(p: ToolPointer): void;
	/** why: the delete gesture for tools that place things. */
	rightClick?(p: ToolPointer): void;
	preview?(p: ToolPointer): void;

	refresh?(): void;
	/**
	 * why: every tool hears every store change, active or not, so it can mirror
	 * state the UI changes without a canvas event.
	 */
	editorChanged?(state: EditorState, prev: EditorState): void;

	clear(): void;
	/**
	 * why: undo, redo and load can remove an element a half-made gesture still
	 * names.
	 */
	reset?(): void;
}
