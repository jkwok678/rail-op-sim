import type { EditorTool, ToolContext, ToolPointer } from "#/editor/tools/Tool";
import { debugLog } from "#/lib/debugLogger";

export class LinkTool implements EditorTool {
	/** why: skips redrawing the same pairing preview on every pointermove. */
	private hoverKey: string | null = null;

	constructor(private readonly ctx: ToolContext) {}

	cursor(): string {
		return "pointer";
	}

	activate(): void {
		const { map, layers } = this.ctx;
		layers.linkHighlight.container.visible = true;
		layers.linkHighlight.sync(map);
		layers.linkHighlight.syncSelection(map);
	}

	deactivate(): void {
		const { map, layers, stores } = this.ctx;
		map.setLinkedTrack1(null);
		map.setLinkedTrack2(null);
		this.clear();
		if (!stores.editor.getState().showLinkHighlights) {
			layers.linkHighlight.container.visible = false;
		} else {
			layers.linkHighlight.sync(map);
			layers.linkHighlight.syncSelection(map);
		}
	}

	click(p: ToolPointer): void {
		const { map, layers } = this.ctx;
		const { gx, gy } = p.cell;
		this.ctx.commit(
			"Link portals",
			{ track: true, linkHighlight: true, status: true },
			() => {
				map.connectTwoLinkedTracks(gx, gy);
			},
		);
		this.ctx.publishTrackStatus();
		layers.track.sync(map);
		// why: highlight data stays current even while the overlay is hidden; visibility is separate.
		layers.linkHighlight.sync(map);
		layers.linkHighlight.syncSelection(map);
		// why: the click took the first pick or finished the pairing, so the preview no longer describes the next click.
		this.clear();
		debugLog("placement", `link click → grid(${gx},${gy})`);
	}

	preview(p: ToolPointer): void {
		const { map, layers } = this.ctx;
		if (!map.getLinkedTrack1()) {
			this.clear();
			return;
		}
		const key = `${p.cell.gx},${p.cell.gy}`;
		if (key === this.hoverKey) return;
		this.hoverKey = key;
		layers.linkHighlight.setLinkPreview(map, p.cell);
	}

	clear(): void {
		if (this.hoverKey === null) return;
		this.hoverKey = null;
		this.ctx.layers.linkHighlight.setLinkPreview(this.ctx.map, null);
	}

	/**
	 * why: the picked portal is a reference on the map, and an undo can remove
	 * that track, so the pick is dropped with the preview.
	 */
	reset(): void {
		const { map, layers } = this.ctx;
		this.clear();
		map.setLinkedTrack1(null);
		map.setLinkedTrack2(null);
		layers.linkHighlight.syncSelection(map);
	}
}
