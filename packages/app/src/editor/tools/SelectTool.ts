import {
	areaBetween,
	deleteArea,
	type MapArea,
	type SignalAspectValue,
	type Track,
} from "@rail-op-sim/shared";
import { setElementName } from "#/editor/nameable";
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

/**
 * why: every mode other than railway puts the tool back here, where the
 * controller sends it no clicks, so selecting stays a railway mode thing.
 */
export class SelectTool implements EditorTool {
	/** why: no corner yet means the press may still be a click, which must not replace the selection with an area. */
	private drag: { press: ToolPointer; corner: GridCell | null } | null = null;

	constructor(private readonly ctx: ToolContext) {}

	cursor(): string {
		return "";
	}

	pointerDown(p: ToolPointer): void {
		this.drag = null;
		if (p.button !== PRIMARY_BUTTON || this.ctx.isPanning()) return;
		this.drag = { press: p, corner: null };
	}

	pointerMove(p: ToolPointer): boolean {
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
		this.selectAt(p.cell.gx, p.cell.gy);
	}

	/** why: the store decides what is selected, so Escape and a tool change clear the outline without knowing about it. */
	editorChanged(state: EditorState, prev: EditorState): void {
		const { selectedElement, selectedArea } = state;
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
		this.ctx.stores.editor.getState().setSelectedArea(null);
	}

	deleteArea(area: MapArea): void {
		const { map, layers, stores } = this.ctx;
		this.ctx.commit(
			"Delete area",
			{
				track: true,
				element: true,
				text: true,
				linkHighlight: true,
				trackColor: true,
				direction: true,
				status: true,
			},
			() => deleteArea(map, area),
		);
		layers.track.sync(map);
		layers.element.sync(map);
		layers.text.sync(map);
		layers.linkHighlight.sync(map);
		layers.trackColor.sync(map);
		layers.direction.sync(map);
		this.ctx.publishTrackStatus();
		stores.editor.getState().setSelectedArea(null);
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
