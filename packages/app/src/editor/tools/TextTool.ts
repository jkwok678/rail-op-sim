import type { FontInfo, Text } from "@rail-op-sim/shared";
import {
	nameableElementAt,
	nameableKindAt,
	setElementName,
} from "#/editor/nameable";
import {
	type EditorTool,
	PRIMARY_BUTTON,
	type ReleaseKind,
	type ToolContext,
	type ToolPointer,
} from "#/editor/tools/Tool";
import {
	PICTURE_ORIGIN,
	pictureItem,
	placePicture,
	TEXT_ORIGIN,
	type TextToolItem,
	type WorldPoint,
} from "#/editor/tools/textToolItems";
import { debugLog } from "#/lib/debugLogger";
import { CELL_SIZE, gridToWorld } from "#/lib/grid";
import { snapToStep } from "#/lib/pixelStep";
import type { EditorState, NameableKind } from "#/store/editor-store";

/** why: the dialogs call back into these methods, so the text model changes in one place. */
export class TextTool implements EditorTool {
	/**
	 * why: the offset keeps the grab point under the cursor. Only the drawing
	 * follows the pointer; the model is written on release, so a cancel is a re-sync.
	 */
	private drag: {
		item: TextToolItem;
		offsetX: number;
		offsetY: number;
	} | null = null;

	constructor(private readonly ctx: ToolContext) {}

	cursor(): string {
		const { labelKind, pictureToPlace } = this.ctx.stores.editor.getState();
		if (labelKind === "text") return "text";
		return pictureToPlace ? "crosshair" : "default";
	}

	preview(p: ToolPointer): void {
		this.ctx.setCursor(this.itemAt(p) ? "move" : this.cursor());
		this.ctx.layers.picture.moveGhost(this.snap(p.world, PICTURE_ORIGIN));
	}

	editorChanged(state: EditorState, prev: EditorState): void {
		if (state.pictureToPlace !== prev.pictureToPlace) {
			this.ctx.layers.picture.setGhost(state.pictureToPlace);
		}
	}

	private snap(at: WorldPoint, origin: number): WorldPoint {
		const { pixelStep } = this.ctx.stores.editor.getState();
		return {
			x: snapToStep(at.x, pixelStep, origin),
			y: snapToStep(at.y, pixelStep, origin),
		};
	}

	/** why: text is drawn over pictures, so it is found first. */
	private itemAt({ world }: ToolPointer): TextToolItem | null {
		const { text: texts, picture: pictures } = this.ctx.layers;
		const text = texts.hitTest(world.x, world.y);
		if (text) return this.textItem(text);
		const picture = pictures.hitTest(world.x, world.y);
		return picture && pictureItem(this.ctx, picture);
	}

	private textItem(text: Text): TextToolItem {
		const { layers, map } = this.ctx;
		return {
			position: gridToWorld(text.getLocationX(), text.getLocationY()),
			origin: TEXT_ORIGIN,
			show: ({ x, y }) => layers.text.moveTo(text, x, y),
			moveTo: ({ x, y }) => this.moveTextTo(text, x, y),
			restore: () => layers.text.sync(map),
			remove: () => this.deleteTextObject(text),
		};
	}

	/** why: null when nothing is being dragged. */
	private dropPoint({ world }: ToolPointer): WorldPoint | null {
		if (!this.drag) return null;
		const { item, offsetX, offsetY } = this.drag;
		const at = { x: world.x - offsetX, y: world.y - offsetY };
		return this.snap(at, item.origin);
	}

	pointerDown(p: ToolPointer): void {
		this.drag = null;
		if (p.button !== PRIMARY_BUTTON || this.ctx.isPanning()) return;
		const item = this.itemAt(p);
		if (!item) return;
		this.drag = {
			item,
			offsetX: p.world.x - item.position.x,
			offsetY: p.world.y - item.position.y,
		};
	}

	pointerMove(p: ToolPointer): boolean {
		const at = this.dropPoint(p);
		if (!this.drag || !at) return false;
		this.ctx.layers.picture.moveGhost(null);
		this.drag.item.show(at);
		return true;
	}

	/**
	 * why: a drag past the threshold commits the move and swallows the click.
	 * Below it nothing has moved, so the release falls through to the click.
	 */
	release(p: ToolPointer, kind: ReleaseKind): boolean {
		const at = this.dropPoint(p);
		const item = this.drag?.item;
		this.drag = null;
		if (!item || !at) return false;
		if (kind === "drag") {
			item.moveTo(at);
			return true;
		}
		// why: a cancel or a sub-threshold wobble must drop the preview drift.
		item.restore();
		return kind === "cancelled";
	}

	click(p: ToolPointer): void {
		const { layers, stores } = this.ctx;
		const editor = stores.editor.getState();

		if (editor.labelKind === "picture") {
			const at = this.snap(p.world, PICTURE_ORIGIN);
			if (editor.pictureToPlace) {
				placePicture(this.ctx, editor.pictureToPlace, at);
			}
			return;
		}

		const hit = layers.text.hitTest(p.world.x, p.world.y);
		if (hit) {
			editor.setPendingText({
				mode: "edit",
				tx: hit.getLocationX(),
				ty: hit.getLocationY(),
			});
			debugLog(
				"placement",
				`text click → edit text at grid(${hit.getLocationX()},${hit.getLocationY()})`,
			);
			return;
		}

		const { gx, gy } = p.cell;
		const kind = nameableKindAt(this.ctx.map, gx, gy);
		if (kind) {
			editor.setPendingNameTarget({ gx, gy, kind });
			return;
		}

		const { x, y } = this.snap(p.world, TEXT_ORIGIN);
		editor.setPendingText({ mode: "place", x, y });
		debugLog(
			"placement",
			`text click → place at world(${x.toFixed(1)},${y.toFixed(1)})`,
		);
	}

	rightClick(p: ToolPointer): void {
		this.itemAt(p)?.remove();
	}

	clear(): void {
		this.ctx.layers.picture.moveGhost(null);
		if (!this.drag) return;
		this.drag.item.restore();
		this.drag = null;
		debugLog("placement", "text tool drag cancelled");
	}

	reset(): void {
		this.clear();
	}

	/**
	 * why: fractional grid coordinates, with y flipped, so gridToWorld round-trips
	 * to the same pixel.
	 */
	placeText(wx: number, wy: number, content: string, font: FontInfo): void {
		const gx = wx / CELL_SIZE;
		const gy = -wy / CELL_SIZE;
		this.ctx.commit("Add text", { text: true }, () => {
			this.ctx.map.createAddText(gx, gy, content, font);
		});
		this.ctx.layers.text.sync(this.ctx.map);
		debugLog(
			"placement",
			`placeText "${content}" at world(${wx.toFixed(1)},${wy.toFixed(1)}) grid(${gx.toFixed(2)},${gy.toFixed(2)})`,
		);
	}

	/**
	 * why: `wx`/`wy` are the left edge and vertical centre, matching the text
	 * layer's anchor, and fractional grid coordinates round-trip through gridToWorld.
	 */
	moveTextTo(text: Text, wx: number, wy: number): void {
		const { map } = this.ctx;
		const gx = wx / CELL_SIZE;
		const gy = -wy / CELL_SIZE;
		// why: moveText also refreshes the editable bounds stored with the location; setLocationX/Y would leave them stale.
		this.ctx.commit("Move text", { text: true }, () => {
			map.setTextToMove(text);
			map.moveText(gx, gy);
			map.setTextToMove(null);
		});
		this.ctx.layers.text.sync(map);
		debugLog(
			"placement",
			`moveTextTo "${text.getReadableText()}" → grid(${gx.toFixed(2)},${gy.toFixed(2)})`,
		);
	}

	getTextByLocation(tx: number, ty: number): Text | null {
		for (const t of this.ctx.map.getTextList()) {
			if (t.getLocationX() === tx && t.getLocationY() === ty) return t;
		}
		return null;
	}

	updateTextAt(tx: number, ty: number, content: string, font?: FontInfo): void {
		const text = this.getTextByLocation(tx, ty);
		if (!text) return;
		const trimmed = content.trim();
		this.ctx.commit(
			trimmed === "" ? "Delete text" : "Edit text",
			{ text: true, element: true, track: true, status: true },
			() => {
				this.ctx.map.changeDeleteText(trimmed, trimmed !== "", text);
				// why: changeDeleteText removes the text when trimmed is empty, so a restyle only applies to one that survived.
				if (trimmed !== "" && font) text.setFont(font);
			},
		);
		this.syncAfterTextChange();
		debugLog("placement", `updateTextAt (${tx},${ty}) → "${trimmed}"`);
	}

	deleteTextObject(text: Text): void {
		this.ctx.commit(
			"Delete text",
			{ text: true, element: true, track: true, status: true },
			() => {
				this.ctx.map.changeDeleteText("", false, text);
			},
		);
		this.syncAfterTextChange();
		debugLog("placement", "deleteTextObject");
	}

	nameElementAt(
		gx: number,
		gy: number,
		content: string,
		kind: NameableKind,
	): void {
		const { map, layers } = this.ctx;
		if (!nameableElementAt(map, gx, gy, kind)) return;

		const trimmed = content.trim();

		this.ctx.commit(
			trimmed === "" ? "Remove name" : "Name element",
			{
				text: true,
				element: true,
				track: kind === "bridgeUnderpass",
				status: true,
			},
			() => setElementName(map, gx, gy, kind, trimmed),
		);

		layers.text.sync(map);
		layers.element.sync(map);
		// why: a bridge or underpass base sprite lives in the track layer and swaps Set/Unset with its name.
		if (kind === "bridgeUnderpass") layers.track.sync(map);
		this.ctx.publishTrackStatus();
		debugLog(
			"placement",
			`nameElementAt "${trimmed}" kind=${kind} at (${gx},${gy})`,
		);
	}

	/**
	 * why: a bridge or underpass base sprite swaps Set/Unset when its name
	 * changes, and that sprite lives in the track layer.
	 */
	private syncAfterTextChange(): void {
		const { map, layers } = this.ctx;
		layers.text.sync(map);
		layers.element.sync(map);
		layers.track.sync(map);
		this.ctx.publishTrackStatus();
	}
}
