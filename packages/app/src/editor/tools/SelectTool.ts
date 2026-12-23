import {
	type AreaValues,
	allowBothDirections,
	areaBetween,
	copyArea,
	countPieces,
	deleteArea,
	InvalidPictureError,
	type MapArea,
	type MapPiece,
	moveArea,
	type Point,
	placePiece,
	type SignalAspectValue,
	setAreaValues,
	type Track,
	type Turn,
	turnPiece,
} from "@rail-op-sim/shared";
import { setElementName } from "#/editor/nameable";
import { commitArea } from "#/editor/tools/commitArea";
import { HeldPiece, type PickUp } from "#/editor/tools/HeldPiece";
import {
	type SectionEdit,
	setSpeedAndLength,
} from "#/editor/tools/SectionTool";
import {
	type EditorTool,
	type GridCell,
	isDrag,
	PRIMARY_BUTTON,
	type ReleaseKind,
	type ToolContext,
	type ToolPointer,
} from "#/editor/tools/Tool";
import { debugLog } from "#/lib/debugLogger";
import { PieceClipboard } from "#/lib/pieceClipboard";
import { describeElementAt } from "#/lib/selectedElement";
import type { EditorState } from "#/store/editor-store";

export interface ElementEdit {
	/** why: null for a piece that is not track, which has no speed or length. */
	speedAndLength: SectionEdit | null;
	/** why: null for a piece that cannot have a name. An empty name removes it. */
	name: string | null;
	/** why: null leaves the aspects alone, which is also the answer for anything but a signal. */
	aspect: SignalAspectValue | null;
}

function editTrack(track: Track, edit: ElementEdit): void {
	if (edit.speedAndLength) setSpeedAndLength(track, edit.speedAndLength);
	if (edit.aspect !== null) track.setAspect(edit.aspect);
}

/** why: the browser keeps about 5 MB for all tabs, and one picture can be more than half of that. */
const ONLY_IN_THIS_TAB =
	"This copy can be pasted here, but not in another tab. It is too big for the browser to share, or the browser blocks it.";

/**
 * why: every mode other than railway puts the tool back here, where the
 * controller sends it no clicks, so selecting stays a railway mode thing.
 */
export class SelectTool implements EditorTool {
	/** why: no corner yet means the press may still be a click, which must not replace the selection with an area. */
	private drag: { press: ToolPointer; corner: GridCell | null } | null = null;

	private held: HeldPiece | null = null;
	/** why: without names, because two places cannot share one and the original still has them, or its new place does. */
	private copied: PickUp | null = null;
	private readonly clipboard = new PieceClipboard();

	constructor(private readonly ctx: ToolContext) {}

	cursor(): string {
		return "";
	}

	pointerDown(p: ToolPointer): void {
		this.drag = null;
		if (this.held) return;
		if (p.button !== PRIMARY_BUTTON || this.ctx.isPanning()) return;
		this.drag = { press: p, corner: null };
	}

	pointerMove(p: ToolPointer): boolean {
		if (this.held) {
			this.held.holdAt(p.cell);
			return true;
		}
		if (!this.drag) return false;
		if (!this.drag.corner && !isDrag(this.drag.press, p)) return false;
		this.dragAreaTo(p.cell);
		return true;
	}

	release(p: ToolPointer, kind: ReleaseKind): boolean {
		if (kind === "drag") this.dragAreaTo(p.cell);
		// why: a drag brought back to where it began has drawn an area, so it is no longer a click.
		const drewArea = Boolean(this.drag?.corner);
		this.drag = null;
		return drewArea;
	}

	click(p: ToolPointer): void {
		if (this.held) this.place(this.held, p.cell);
		else this.selectAt(p.cell.gx, p.cell.gy);
	}

	rightClick(): void {
		this.dropPiece();
	}

	/** why: the art of the old theme is gone by the time this is called. */
	refresh(): void {
		this.held?.redraw();
	}

	/** why: the store decides what is selected, so Escape and a tool change clear the outline without knowing about it. */
	editorChanged(state: EditorState, prev: EditorState): void {
		const { selectedElement, selectedArea } = state;
		if (this.held) {
			if (state.heldPiece) this.followPointer(this.held);
			else this.dropPiece();
		}
		if (selectedArea !== prev.selectedArea) {
			this.ctx.layers.linkHighlight.setAreaSelection(selectedArea);
			// why: Escape in the middle of a drag would otherwise bring the area back on the next move.
			if (!selectedArea) this.drag = null;
		}
		if (selectedElement !== prev.selectedElement) {
			this.ctx.layers.linkHighlight.setElementSelection(selectedElement);
		}
		// why: undo and redo can change the element, or take it away, without going through this tool.
		if (selectedElement && state.historyRevision !== prev.historyRevision) {
			this.selectAt(selectedElement.gx, selectedElement.gy);
		}
	}

	/** why: a pointer leaving the canvas for the panel must not drop the selection the panel edits, nor end a drag that may come back. */
	clear(): void {}

	deactivate(): void {
		this.drag = null;
	}

	reset(): void {
		this.drag = null;
		this.dropPiece();
		this.ctx.stores.editor.getState().setSelectedArea(null);
	}

	pickUpArea(how: "cut" | "copy"): void {
		const { map, stores } = this.ctx;
		const area = stores.editor.getState().selectedArea;
		// why: placing an empty piece would only erase what it lands on.
		if (!area || countPieces(map, area) === 0) return;
		const at = { x: area.left, y: area.bottom };
		this.copied = {
			piece: copyArea(map, area, { names: false }),
			at,
			original: null,
		};
		const { loadError, setLoadError } = stores.timetable.getState();
		if (!this.clipboard.write(this.copied.piece)) {
			if (how === "copy") setLoadError(ONLY_IN_THIS_TAB);
		} else if (loadError === ONLY_IN_THIS_TAB) setLoadError(null);
		this.pickUp(
			how === "copy"
				? this.copied
				: { piece: copyArea(map, area, { names: true }), at, original: area },
		);
	}

	turn(turn: Turn): void {
		const area = this.ctx.stores.editor.getState().selectedArea;
		if (this.held) this.turnHeld(this.held, turn);
		else if (area) this.turnArea(area, turn);
	}

	/** why: a piece in hand stays there, or cut, paste and click would turn a move into a copy. */
	paste(): void {
		if (this.held) return;
		const piece = this.clipboard.readFromOtherTab();
		// why: where it lay in the other railway means nothing in this one.
		if (piece) this.copied = { piece, at: { x: 0, y: 0 }, original: null };
		if (!this.copied) return;
		const editor = this.ctx.stores.editor.getState();
		if (editor.tool !== "select") editor.setTool("select");
		this.pickUp(this.copied);
	}

	dropPiece(): void {
		const { held } = this;
		if (!held) return;
		this.held = null;
		held.destroy();
		this.ctx.stores.editor.getState().setHeldPiece(null);
	}

	deleteArea(area: MapArea): void {
		const { map, stores } = this.ctx;
		commitArea(this.ctx, "Delete area", () => deleteArea(map, area));
		stores.editor.getState().setSelectedArea(null);
	}

	applyAreaValues(values: AreaValues): void {
		const { map, stores } = this.ctx;
		const area = stores.editor.getState().selectedArea;
		if (!area) return;
		commitArea(this.ctx, "Change speed & length", () =>
			setAreaValues(map, area, values),
		);
	}

	allowBothDirections(): void {
		const { map, stores } = this.ctx;
		const editor = stores.editor.getState();
		const area = editor.selectedArea;
		if (!area || !editor.trackStatus?.connected) return;
		commitArea(this.ctx, "Allow both directions", () =>
			allowBothDirections(map, area),
		);
		// why: the arrows are the only sign on the map that anything happened.
		if (!editor.showDirections) editor.toggleShowDirections();
	}

	applyEdit(edit: ElementEdit): void {
		const { map, layers, stores } = this.ctx;
		const selected = stores.editor.getState().selectedElement;
		if (!selected) return;
		const { gx, gy, name } = selected;
		this.ctx.commit(
			"Edit element",
			{
				track: true,
				element: true,
				text: true,
				trackColor: true,
				status: true,
			},
			() => {
				const track = map.getTrackAt(gx, gy);
				if (track) editTrack(track, edit);
				if (name && edit.name !== null) {
					setElementName(map, gx, gy, name.kind, edit.name.trim());
				}
			},
		);
		layers.track.sync(map);
		layers.element.sync(map);
		layers.text.sync(map);
		this.ctx.publishTrackStatus();
		debugLog("placement", `applyEdit — element at (${gx},${gy})`);
	}

	private turnHeld(held: HeldPiece, turn: Turn): void {
		held.turn(turn);
		// why: the piece in hand always came from the last copy, so pasting again gives what was placed.
		if (this.copied) {
			this.copied = {
				...this.copied,
				piece: turnPiece(this.copied.piece, turn),
			};
			this.clipboard.rewrite(this.copied.piece);
		}
	}

	private turnArea(area: MapArea, turn: Turn): void {
		const { map } = this.ctx;
		const piece = turnPiece(copyArea(map, area, { names: true }), turn);
		const at = { x: area.left, y: area.bottom };
		if (piece.width === area.right - area.left + 1) {
			commitArea(this.ctx, "Turn area", () => moveArea(map, area, at, piece));
			return;
		}
		// why: the new shape covers cells outside the area, so the author chooses where it goes.
		this.pickUpArea("cut");
		if (this.held) this.turnHeld(this.held, turn);
	}

	private pickUp(pickUp: PickUp): void {
		this.drag = null;
		this.dropPiece();
		this.held = new HeldPiece(this.ctx, pickUp);
	}

	/** why: panning with the arrow keys and zooming move the map under a still pointer, and each reaches the store. */
	private followPointer(held: HeldPiece): void {
		const cell = this.ctx.pointerCell();
		if (cell) held.holdAt(cell);
	}

	private place(held: HeldPiece, cell: GridCell): void {
		const { map, stores } = this.ctx;
		const { original, piece } = held;
		const area = held.areaUnder(cell);
		const at = { x: area.left, y: area.bottom };
		this.dropPiece();
		if (!original) {
			if (!this.pasteAt(piece, at)) return;
		} else if (
			held.turned ||
			original.left !== at.x ||
			original.bottom !== at.y
		) {
			commitArea(this.ctx, "Move area", () =>
				moveArea(map, original, at, piece),
			);
		}
		stores.editor.getState().setSelectedArea(area);
	}

	private pasteAt(piece: MapPiece, at: Point): boolean {
		const { map, stores } = this.ctx;
		try {
			commitArea(this.ctx, "Paste area", () => placePiece(map, piece, at));
			return true;
		} catch (err) {
			if (!(err instanceof InvalidPictureError)) throw err;
			stores.timetable.getState().setLoadError(err.message);
			return false;
		}
	}

	private dragAreaTo(cell: GridCell): void {
		if (!this.drag) return;
		const { press, corner } = this.drag;
		if (corner?.gx === cell.gx && corner.gy === cell.gy) return;
		this.drag.corner = cell;
		this.ctx.stores.editor
			.getState()
			.setSelectedArea(
				areaBetween(press.cell.gx, press.cell.gy, cell.gx, cell.gy),
			);
	}

	private selectAt(gx: number, gy: number): void {
		const { map, stores } = this.ctx;
		stores.editor.getState().setSelectedElement(describeElementAt(map, gx, gy));
	}
}
