import {
	clearPreferredDirectionsAlongPath,
	findPathBetween,
	setPreferredDirectionsAlongPath,
	type Track,
} from "@rail-op-sim/shared";
import type { EditorTool, ToolContext, ToolPointer } from "#/editor/tools/Tool";
import { debugLog } from "#/lib/debugLogger";
import type { EditorState } from "#/store/editor-store";

export class DirectionTool implements EditorTool {
	/** why: skips re-running the route search on every pointermove. */
	private hoverKey: string | null = null;

	constructor(private readonly ctx: ToolContext) {}

	cursor(): string {
		return "pointer";
	}

	activate(): void {
		const { map, layers } = this.ctx;
		layers.direction.sync(map);
		layers.direction.container.visible = true;
	}

	deactivate(): void {
		const { layers, stores } = this.ctx;
		this.clear();
		layers.direction.setSelection(null);
		if (!stores.editor.getState().showDirections) {
			layers.direction.container.visible = false;
		}
	}

	/**
	 * why: the pending start and the set/erase mode can change with no canvas
	 * click — re-clicking the tool resets the start, and the toolbar flips the mode.
	 */
	editorChanged(state: EditorState, prev: EditorState): void {
		const startChanged =
			state.directionStart !== prev.directionStart && state.tool === prev.tool;
		if (startChanged || state.directionMode !== prev.directionMode) {
			this.ctx.layers.direction.setSelection(
				state.directionStart,
				state.directionMode === "erase",
			);
			this.hoverKey = null;
		}
	}

	click(p: ToolPointer): void {
		const { map, stores } = this.ctx;
		const editor = stores.editor.getState();
		// why: the toolbar disables the tool on a disconnected map, but the map can change mid-gesture.
		if (!editor.trackStatus?.connected) {
			debugLog("placement", "direction click ignored — railway not joined");
			return;
		}

		const erasing = editor.directionMode === "erase";
		const { cell } = p;
		const track = map.getTrackAt(cell.gx, cell.gy);
		if (!track) {
			this.endGesture("empty cell, cleared");
			return;
		}

		const { directionStart } = editor;
		if (!directionStart) {
			editor.setDirectionStart(cell);
			this.ctx.layers.direction.setSelection(cell, erasing);
			this.hoverKey = null;
			debugLog(
				"placement",
				`direction ${erasing ? "erase" : "set"} click → start at (${cell.gx},${cell.gy})`,
			);
			return;
		}

		if (directionStart.gx === cell.gx && directionStart.gy === cell.gy) {
			this.endGesture("cancelled start");
			return;
		}

		const startTrack = map.getTrackAt(directionStart.gx, directionStart.gy);
		if (!startTrack) {
			this.endGesture("start track gone, cleared");
			return;
		}

		if (erasing) this.eraseAlong(startTrack, track);
		else if (!this.assignAlong(startTrack, track)) return;
		this.endGesture(null);
	}

	rightClick(p: ToolPointer): void {
		const { map, layers } = this.ctx;
		const { gx, gy } = p.cell;
		const track = map.getTrackAt(gx, gy);
		if (!track?.hasPreferredDirection()) return;
		this.ctx.commit(
			"Clear directions",
			{ direction: true, status: true },
			() => {
				track.clearPreferredDirections();
			},
		);
		layers.direction.sync(map);
		this.ctx.publishTrackStatus();
		debugLog(
			"placement",
			`right-click → clearPreferredDirections at (${gx},${gy})`,
		);
	}

	preview(p: ToolPointer): void {
		const { map, layers, stores } = this.ctx;
		const { directionStart } = stores.editor.getState();
		const { cell } = p;
		const end = directionStart ? map.getTrackAt(cell.gx, cell.gy) : null;
		// why: a click on the start cancels the gesture, so that hover shows no route.
		if (
			!directionStart ||
			!end ||
			(cell.gx === directionStart.gx && cell.gy === directionStart.gy)
		) {
			this.clear();
			return;
		}

		const key = `${cell.gx},${cell.gy}`;
		if (key === this.hoverKey) return;
		this.hoverKey = key;

		const start = map.getTrackAt(directionStart.gx, directionStart.gy);
		const path = start
			? findPathBetween(map, start, end, { respectOneWay: true })
			: null;
		layers.direction.setRoutePreview(map, path, cell);
	}

	clear(): void {
		if (this.hoverKey === null) return;
		this.hoverKey = null;
		this.ctx.layers.direction.setRoutePreview(this.ctx.map, null, null);
	}

	/** why: an undo can remove the track the pending start still names. */
	reset(): void {
		this.clear();
		this.ctx.layers.direction.setSelection(null);
		this.ctx.stores.editor.getState().setDirectionStart(null);
	}

	private eraseAlong(startTrack: Track, track: Track): void {
		const { map } = this.ctx;
		const result = this.ctx.commit(
			"Erase directions",
			{ direction: true, status: true },
			() => clearPreferredDirectionsAlongPath(map, startTrack, track),
		);
		if (result === null) {
			debugLog("placement", "direction erase click → no path found");
		} else if (result.removed === 0) {
			// why: the path carried no directions either way, so there is nothing to undo.
			debugLog(
				"placement",
				`direction erase click → nothing to remove (path length=${result.path.length})`,
			);
		} else {
			this.syncAfterChange();
			debugLog(
				"placement",
				`direction erase click → removed ${result.removed} along path length=${result.path.length}`,
			);
		}
	}

	/**
	 * why: returns false while the gesture stays open. The route ends facing a
	 * switch, and the next click past it chooses the branch.
	 */
	private assignAlong(startTrack: Track, track: Track): boolean {
		const { map, stores } = this.ctx;
		const result = this.ctx.commit(
			"Set directions",
			{ direction: true, status: true },
			() => setPreferredDirectionsAlongPath(map, startTrack, track),
		);
		if (result === null) {
			debugLog("placement", "direction click → no path found");
		} else if (result.facingSwitchEndpoint) {
			stores.editor
				.getState()
				.setDirectionHint("Click past the switch to choose a branch");
			debugLog(
				"placement",
				`direction click → facing switch, kept start (path length=${result.path.length})`,
			);
			return false;
		} else if (result.applied === 0) {
			// why: every pair was already set, or none could be determined, so nothing was written to undo.
			debugLog(
				"placement",
				`direction click → no directions applied (path length=${result.path.length})`,
			);
		} else {
			this.syncAfterChange();
			debugLog(
				"placement",
				`direction click → assigned ${result.applied} along path length=${result.path.length}`,
			);
		}
		return true;
	}

	private syncAfterChange(): void {
		this.ctx.layers.direction.sync(this.ctx.map);
		this.ctx.publishTrackStatus();
	}

	private endGesture(reason: string | null): void {
		const { layers, stores } = this.ctx;
		const editor = stores.editor.getState();
		editor.setDirectionStart(null);
		layers.direction.setSelection(null, editor.directionMode === "erase");
		this.hoverKey = null;
		if (reason) debugLog("placement", `direction click → ${reason}`);
	}
}
