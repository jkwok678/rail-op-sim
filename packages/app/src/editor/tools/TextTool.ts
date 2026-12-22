import type { FontInfo, NamedElement, Text } from "@rail-op-sim/shared";
import {
	type EditorTool,
	PRIMARY_BUTTON,
	type ReleaseKind,
	type ToolContext,
	type ToolPointer,
} from "#/editor/tools/Tool";
import { debugLog } from "#/lib/debugLogger";
import { CELL_SIZE, gridToWorld } from "#/lib/grid";
import type { NameableKind } from "#/store/editor-store";

/** why: the dialogs call back into these methods, so the text model changes in one place. */
export class TextTool implements EditorTool {
	/**
	 * why: the offset keeps the grab point under the cursor. Only the sprite
	 * follows the pointer; the model is written on release, so a cancel is a re-sync.
	 */
	private drag: { text: Text; offsetX: number; offsetY: number } | null = null;

	constructor(private readonly ctx: ToolContext) {}

	cursor(): string {
		return "text";
	}

	preview(p: ToolPointer): void {
		const hit = this.ctx.layers.text.hitTest(p.world.x, p.world.y);
		this.ctx.setCursor(hit ? "move" : "text");
	}

	pointerDown(p: ToolPointer): void {
		this.drag = null;
		if (p.button !== PRIMARY_BUTTON || this.ctx.isPanning()) return;
		const hit = this.ctx.layers.text.hitTest(p.world.x, p.world.y);
		if (!hit) return;
		const anchor = gridToWorld(hit.getLocationX(), hit.getLocationY());
		this.drag = {
			text: hit,
			offsetX: p.world.x - anchor.x,
			offsetY: p.world.y - anchor.y,
		};
		debugLog(
			"placement",
			`text drag armed at grid(${hit.getLocationX()},${hit.getLocationY()})`,
		);
	}

	pointerMove(p: ToolPointer): boolean {
		if (!this.drag) return false;
		this.ctx.layers.text.moveTo(
			this.drag.text,
			p.world.x - this.drag.offsetX,
			p.world.y - this.drag.offsetY,
		);
		return true;
	}

	/**
	 * why: a drag past the threshold commits the move and swallows the click.
	 * Below it the text never moved, so the release falls through to the click
	 * and opens the edit dialog.
	 */
	release(p: ToolPointer, kind: ReleaseKind): boolean {
		const drag = this.drag;
		this.drag = null;
		if (!drag) return false;
		if (kind === "drag") {
			this.moveTextTo(
				drag.text,
				p.world.x - drag.offsetX,
				p.world.y - drag.offsetY,
			);
			return true;
		}
		// why: a cancel or a sub-threshold wobble must drop the preview drift.
		this.ctx.layers.text.sync(this.ctx.map);
		return kind === "cancelled";
	}

	click(p: ToolPointer): void {
		const { layers, stores } = this.ctx;
		const editor = stores.editor.getState();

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
		const kind = this.nameableKindAt(gx, gy);
		if (kind) {
			editor.setPendingNameTarget({ gx, gy, kind });
			return;
		}

		editor.setPendingText({ mode: "place", x: p.world.x, y: p.world.y });
		debugLog(
			"placement",
			`text click → place at world(${p.world.x.toFixed(1)},${p.world.y.toFixed(1)})`,
		);
	}

	rightClick(p: ToolPointer): void {
		const hit = this.ctx.layers.text.hitTest(p.world.x, p.world.y);
		if (hit) this.deleteTextObject(hit);
	}

	clear(): void {
		if (!this.drag) return;
		this.drag = null;
		this.ctx.layers.text.sync(this.ctx.map);
		debugLog("placement", "text drag cancelled");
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

	/**
	 * why: an unnamed element with text goes through createAddLinkText, which
	 * flood-fills adjacent elements of the same domain. Named locations stay in
	 * their own domain; tracks, concourses and bridges share the other.
	 */
	nameElementAt(
		gx: number,
		gy: number,
		content: string,
		kind: NameableKind,
	): void {
		const { map, layers } = this.ctx;
		const element = this.nameableElementAt(gx, gy, kind);
		if (!element) return;

		const trimmed = content.trim();

		this.ctx.commit(
			trimmed === "" ? "Remove name" : "Name element",
			{
				text: true,
				element: true,
				track: kind === "bridgeUnderpass",
				status: true,
			},
			() => {
				if (element.getNamed()) {
					const text = element.getText();
					if (text) map.changeDeleteText(trimmed, trimmed !== "", text);
				} else if (trimmed !== "") {
					map.createAddLinkText(gx, gy, trimmed, true, {
						family: "JetBrains Mono",
						pointSize: 12,
					});
				}
			},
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
	 * why: a cell can hold more than one nameable thing, and the click names
	 * the first of named location, concourse, bridge or underpass, then platform.
	 */
	private nameableKindAt(gx: number, gy: number): NameableKind | null {
		const { map } = this.ctx;
		if (map.getNamedLocationAt(gx, gy)) return "namedLocation";
		if (map.getConcourseAt(gx, gy)) return "concourse";
		const track = map.getTrackAt(gx, gy);
		if (track?.data.kind === "bridgeUnderpass") return "bridgeUnderpass";
		if (track?.hasPlatform()) return "platform";
		return null;
	}

	private nameableElementAt(
		gx: number,
		gy: number,
		kind: NameableKind,
	): NamedElement | null {
		const { map } = this.ctx;
		switch (kind) {
			case "namedLocation":
				return map.getNamedLocationAt(gx, gy);
			case "concourse":
				return map.getConcourseAt(gx, gy);
			case "platform":
			case "bridgeUnderpass":
				return map.getTrackAt(gx, gy);
		}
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
