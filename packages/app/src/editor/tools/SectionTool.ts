import { findPathBetween, type Track } from "@rail-op-sim/shared";
import type { EditorTool, ToolContext, ToolPointer } from "#/editor/tools/Tool";
import { debugLog } from "#/lib/debugLogger";

export interface SectionEdit {
	mainSpeed: number;
	mainLength: number;
	secondarySpeed?: number;
	secondaryLength?: number;
}

export function setSpeedAndLength(track: Track, values: SectionEdit): void {
	track.setTrackMainSpeed(values.mainSpeed);
	track.setTrackMainLength(values.mainLength);
	if (values.secondarySpeed !== undefined) {
		track.setTrackSecondarySpeed(values.secondarySpeed);
	}
	if (values.secondaryLength !== undefined) {
		track.setTrackSecondaryLength(values.secondaryLength);
	}
}

export class SectionTool implements EditorTool {
	/** why: skips re-running the route search on every pointermove. */
	private hoverKey: string | null = null;

	constructor(private readonly ctx: ToolContext) {}

	cursor(): string {
		return "pointer";
	}

	activate(): void {
		this.ctx.layers.trackColor.show(this.ctx.map);
	}

	deactivate(): void {
		const { layers, stores } = this.ctx;
		this.hoverKey = null;
		layers.linkHighlight.clearSectionHighlight();
		layers.trackColor.hide();
		if (!stores.editor.getState().showLinkHighlights) {
			layers.linkHighlight.container.visible = false;
		}
	}

	click(p: ToolPointer): void {
		const { map, layers, stores } = this.ctx;
		const { cell } = p;
		const track = map.getTrackAt(cell.gx, cell.gy);
		if (!track) {
			this.cancelSelection("empty cell");
			return;
		}

		const editor = stores.editor.getState();
		const { sectionStart } = editor;
		if (!sectionStart) {
			editor.setSectionStart({ gx: cell.gx, gy: cell.gy });
			this.hoverKey = null;
			// why: the first click has no route yet, and the start still needs an outline.
			layers.linkHighlight.highlightSection(map, [], cell, null);
			layers.linkHighlight.container.visible = true;
			debugLog("placement", `section click → start at (${cell.gx},${cell.gy})`);
			return;
		}

		const startTrack = map.getTrackAt(sectionStart.gx, sectionStart.gy);
		if (!startTrack) {
			this.cancelSelection("start track gone");
			return;
		}

		const path = findPathBetween(map, startTrack, track);
		if (!path) {
			this.cancelSelection("no path found");
			return;
		}

		const coords = path.map((t) => ({
			gx: t.getLocationX(),
			gy: t.getLocationY(),
		}));
		const end = { gx: cell.gx, gy: cell.gy };
		editor.setSectionEnd(end, coords);
		layers.linkHighlight.highlightSection(map, coords, sectionStart, end);
		layers.linkHighlight.container.visible = true;
		layers.trackColor.show(map);
		this.hoverKey = null;
		debugLog(
			"placement",
			`section click → end at (${cell.gx},${cell.gy}), path length=${coords.length}`,
		);
	}

	/**
	 * why: matches the direction tool's preview so both two-click gestures read
	 * the same way.
	 */
	preview(p: ToolPointer): void {
		const { map, layers, stores } = this.ctx;
		const { sectionStart } = stores.editor.getState();
		const { cell } = p;
		const end = sectionStart ? map.getTrackAt(cell.gx, cell.gy) : null;
		// why: a click on the start re-picks the same cell, so that hover shows no route.
		if (
			!sectionStart ||
			!end ||
			(cell.gx === sectionStart.gx && cell.gy === sectionStart.gy)
		) {
			this.clear();
			return;
		}

		const key = `${cell.gx},${cell.gy}`;
		if (key === this.hoverKey) return;
		this.hoverKey = key;

		const start = map.getTrackAt(sectionStart.gx, sectionStart.gy);
		const path = start ? findPathBetween(map, start, end) : null;
		layers.linkHighlight.setSectionPreview(
			path
				? path.map((t) => ({ gx: t.getLocationX(), gy: t.getLocationY() }))
				: null,
			cell,
		);
	}

	clear(): void {
		if (this.hoverKey === null) return;
		this.hoverKey = null;
		this.ctx.layers.linkHighlight.setSectionPreview(null, null);
	}

	/** why: undo and redo can remove track the section runs over, and the open form still holds the old values. */
	reset(): void {
		this.clear();
		this.ctx.stores.editor.getState().clearSectionSelection();
		this.clearSectionHighlight();
	}

	applySectionEdit(values: SectionEdit): void {
		const count = this.mutateSelectedSection("Change speed & length", (track) =>
			setSpeedAndLength(track, values),
		);
		debugLog("placement", `applySectionEdit — ${count} tracks updated`);
	}

	restoreSection(): void {
		const count = this.mutateSelectedSection(
			"Restore section defaults",
			(track) => {
				track.restoreDefaults();
			},
		);
		debugLog("placement", `restoreSection — ${count} tracks reset to defaults`);
	}

	restoreAllDefaults(): void {
		this.commitValues("Restore all defaults", () =>
			this.ctx.map.forEachTrack((track) => track.restoreDefaults()),
		);
		// why: the open form still holds the old values, and applying it would bring them back.
		this.ctx.stores.editor.getState().clearSectionSelection();
		this.clearSectionHighlight();
	}

	clearSectionHighlight(): void {
		this.ctx.layers.linkHighlight.clearSectionHighlight();
	}

	private mutateSelectedSection(
		label: string,
		mutate: (track: Track) => void,
	): number {
		const { map, layers, stores } = this.ctx;
		const { sectionTracks } = stores.editor.getState();
		this.commitValues(label, () => {
			for (const coord of sectionTracks) {
				const track = map.getTrackAt(coord.gx, coord.gy);
				if (track) mutate(track);
			}
		});
		// why: the purple route tint would cover the speed and length colours just applied.
		layers.linkHighlight.setSectionRouteVisible(false);
		return sectionTracks.length;
	}

	private commitValues(label: string, edit: () => void): void {
		const { map, layers } = this.ctx;
		this.ctx.commit(
			label,
			{ track: true, trackColor: true, status: true },
			edit,
		);
		layers.track.sync(map);
		layers.trackColor.show(map);
		this.ctx.publishTrackStatus();
	}

	private cancelSelection(reason: string): void {
		const { layers, stores } = this.ctx;
		stores.editor.getState().clearSectionSelection();
		this.clear();
		layers.linkHighlight.clearSectionHighlight();
		layers.trackColor.hide();
		debugLog("placement", `section click → ${reason}, cleared`);
	}
}
