import {
	createTrackData,
	ElementAlreadyExistsError,
	isOneOf,
	kindToPhrase,
	ParapetType,
	Platform,
	type TrackKind,
} from "@rail-op-sim/shared";
import type { Sprite } from "pixi.js";
import type { EditorTool, ToolContext, ToolPointer } from "#/editor/tools/Tool";
import { debugLog } from "#/lib/debugLogger";
import { gridToWorld } from "#/lib/grid";
import { makeTrackSprite } from "#/renderer/layers/TrackLayer";
import { type ElementKind, isTrackKind } from "#/store/editor-store";

const PLATFORM_SIDES: Readonly<Partial<Record<string, Platform>>> = {
	PLATFORM_LEFT_SET: Platform.LEFT,
	PLATFORM_RIGHT_SET: Platform.RIGHT,
	PLATFORM_UP_SET: Platform.UP,
	PLATFORM_DOWN_SET: Platform.DOWN,
};

const PARAPET_TYPES: readonly ParapetType[] = Object.values(ParapetType);

function platformSubtypeToSide(subtype: string): Platform | null {
	return Object.hasOwn(PLATFORM_SIDES, subtype)
		? (PLATFORM_SIDES[subtype] ?? null)
		: null;
}

const ELEMENT_LABELS: Record<ElementKind, string> = {
	namedLocation: "Add named location",
	concourse: "Add concourse",
	parapet: "Add parapet",
	platform: "Add platform",
	levelCrossing: "Add level crossing",
};

export class AddTool implements EditorTool {
	private ghostSprite: Sprite | null = null;
	private ghostSubtype: string | null = null;
	private ghostAspect: number | undefined = undefined;

	constructor(private readonly ctx: ToolContext) {}

	cursor(): string {
		return this.ctx.stores.editor.getState().selectedSubtype ? "crosshair" : "";
	}

	deactivate(): void {
		this.clearGhostSprite();
		this.ctx.ghost.visible = false;
	}

	clear(): void {
		this.ctx.ghost.visible = false;
	}

	preview(p: ToolPointer): void {
		const { ghost, stores } = this.ctx;
		if (!stores.editor.getState().selectedSubtype || !this.ghostSprite) {
			ghost.visible = false;
			return;
		}
		const { x, y } = gridToWorld(p.cell.gx, p.cell.gy);
		ghost.position.set(x, y);
		ghost.visible = true;
	}

	invalidate(): void {
		this.ghostSubtype = null;
		this.ghostAspect = undefined;
	}

	refresh(): void {
		const { ghost, textures, stores } = this.ctx;
		const { selectedSubtype, selectedKind, selectedAspect } =
			stores.editor.getState();

		if (!selectedSubtype) {
			this.clearGhostSprite();
			ghost.visible = false;
			return;
		}

		const aspect = selectedKind === "signal" ? selectedAspect : undefined;
		if (
			selectedSubtype === this.ghostSubtype &&
			aspect === this.ghostAspect &&
			this.ghostSprite
		) {
			return;
		}

		const texture = textures.get(selectedSubtype, aspect);
		if (!texture) {
			debugLog(
				"placement",
				`refreshGhost — no texture for "${selectedSubtype}" aspect=${aspect}`,
			);
			return;
		}

		this.clearGhostSprite();
		const sprite = makeTrackSprite(texture, 0, 0);
		ghost.addChild(sprite);
		this.ghostSprite = sprite;
		this.ghostSubtype = selectedSubtype;
		this.ghostAspect = aspect;
	}

	click(p: ToolPointer): void {
		const { selectedKind, selectedSubtype } = this.ctx.stores.editor.getState();
		const { gx, gy } = p.cell;
		const worldPos = gridToWorld(gx, gy);
		debugLog(
			"placement",
			`click — screen(${p.clientX},${p.clientY}) → grid(${gx},${gy}) → world(${worldPos.x.toFixed(1)},${worldPos.y.toFixed(1)})`,
		);
		if (!selectedKind || !selectedSubtype) return;

		if (isTrackKind(selectedKind))
			this.placeTrack(selectedKind, selectedSubtype, gx, gy);
		else this.placeElement(selectedKind, selectedSubtype, gx, gy);
	}

	rightClick(p: ToolPointer): void {
		const { map } = this.ctx;
		const { gx, gy } = p.cell;
		// why: a crossing or a platform sits on the track, so each peels off before the cell itself is deleted.
		if (this.removeLevelCrossing(gx, gy)) return;
		if (this.removePlatform(gx, gy)) return;
		this.deleteWholeElement(gx, gy, () => map.deleteElement(gx, gy));
	}

	/** why: Delete names the whole cell, so it does in one undo step what right-clicking until the cell is empty does in several. */
	deleteCell(gx: number, gy: number): void {
		const { map } = this.ctx;
		this.deleteWholeElement(gx, gy, () => {
			// why: taking the platform off first keeps the name on the rest of its station.
			map.removePlatform(gx, gy);
			const deleted = map.deleteElement(gx, gy);
			// why: the first delete takes only a named location that sits on the track.
			if (map.getTrackAt(gx, gy)) map.deleteElement(gx, gy);
			return deleted;
		});
	}

	private removeLevelCrossing(gx: number, gy: number): boolean {
		const { map, layers } = this.ctx;
		if (
			!this.ctx.commit("Remove level crossing", { element: true }, () =>
				map.removeLevelCrossing(gx, gy),
			)
		) {
			return false;
		}
		layers.element.sync(map);
		debugLog("placement", `right-click → removeLevelCrossing at (${gx},${gy})`);
		return true;
	}

	private removePlatform(gx: number, gy: number): boolean {
		const { map, layers } = this.ctx;
		if (
			!this.ctx.commit(
				"Remove platform",
				{ element: true, text: true, status: true },
				() => map.removePlatform(gx, gy),
			)
		) {
			return false;
		}
		layers.element.sync(map);
		// why: removing a platform can unlink a name it shared with the track.
		layers.text.sync(map);
		this.ctx.publishTrackStatus();
		debugLog("placement", `right-click → removePlatform at (${gx},${gy})`);
		return true;
	}

	private deleteWholeElement(
		gx: number,
		gy: number,
		remove: () => boolean,
	): void {
		const deleted = this.ctx.commit(
			"Delete element",
			{
				track: true,
				element: true,
				text: true,
				linkHighlight: true,
				trackColor: true,
				direction: true,
				status: true,
			},
			remove,
		);
		debugLog(
			"placement",
			`deleteElement at (${gx},${gy}) — ${deleted ? "removed" : "nothing there"}`,
		);
		if (deleted) this.refreshAfterDelete(gx, gy);
	}

	private placeTrack(
		kind: TrackKind,
		subtype: string,
		gx: number,
		gy: number,
	): void {
		const { map, layers, stores } = this.ctx;
		const { selectedAspect } = stores.editor.getState();
		const aspect = kind === "signal" ? selectedAspect : undefined;
		try {
			const trackData = createTrackData(
				kind,
				subtype,
				kind === "signal" ? { aspect: selectedAspect } : undefined,
			);
			this.ctx.commit(
				`Add ${kindToPhrase(kind)}`,
				{
					track: true,
					linkHighlight: true,
					trackColor: true,
					direction: true,
					status: true,
				},
				() => {
					map.addTrack(trackData, gx, gy);
				},
			);
			this.ctx.publishTrackStatus();
			debugLog(
				"placement",
				`addTrack OK — kind=${kind} subtype=${subtype} at (${gx},${gy})`,
			);
		} catch (err) {
			if (err instanceof ElementAlreadyExistsError) {
				debugLog(
					"placement",
					`addTrack SKIP — element already exists at (${gx},${gy})`,
				);
				return;
			}
			console.error("AddTool: addTrack failed", err);
			return;
		}
		layers.track.upsertCell(subtype, gx, gy, aspect);
		layers.linkHighlight.sync(map);
		layers.trackColor.sync(map);
		layers.direction.sync(map);
	}

	private placeElement(
		kind: ElementKind,
		subtype: string,
		gx: number,
		gy: number,
	): void {
		const { map, layers } = this.ctx;
		try {
			this.ctx.commit(
				ELEMENT_LABELS[kind],
				{ element: true, text: true, status: true },
				() => {
					switch (kind) {
						case "namedLocation":
							map.createAddNamedLocation(gx, gy);
							debugLog("placement", `createAddNamedLocation at (${gx},${gy})`);
							break;
						case "concourse":
							map.createAddConcourse(gx, gy);
							debugLog("placement", `createAddConcourse at (${gx},${gy})`);
							break;
						case "parapet":
							if (isOneOf(PARAPET_TYPES, subtype)) {
								map.createAddParapet(subtype, gx, gy);
								debugLog(
									"placement",
									`createAddParapet type=${subtype} at (${gx},${gy})`,
								);
							}
							break;
						case "platform": {
							const side = platformSubtypeToSide(subtype);
							if (side !== null) {
								map.addPlatform(side, gx, gy);
								debugLog(
									"placement",
									`addPlatform side=${side} at (${gx},${gy})`,
								);
							}
							break;
						}
						case "levelCrossing":
							map.addLevelCrossing(gx, gy);
							debugLog("placement", `addLevelCrossing at (${gx},${gy})`);
							break;
					}
				},
			);
		} catch (err) {
			// why: a duplicate, or a side the track cannot take, is a no-op rather than a failure.
			debugLog("placement", `placeElement SKIP — ${err}`);
			return;
		}
		layers.element.sync(map);
		layers.text.sync(map);
		// why: a new platform, concourse or named location needs a name before the railway is complete.
		this.ctx.publishTrackStatus();
	}

	private refreshAfterDelete(gx: number, gy: number): void {
		const { map, layers } = this.ctx;
		// why: a named location rides on a track, and deleting it leaves the track in place.
		if (!map.getTrackAt(gx, gy)) layers.track.removeCell(gx, gy);
		layers.element.sync(map);
		layers.text.sync(map);
		layers.linkHighlight.sync(map);
		layers.trackColor.sync(map);
		layers.direction.sync(map);
		this.ctx.publishTrackStatus();
	}

	private clearGhostSprite(): void {
		if (this.ghostSprite) {
			this.ctx.ghost.removeChild(this.ghostSprite);
			this.ghostSprite.destroy();
			this.ghostSprite = null;
		}
		this.ghostSubtype = null;
		this.ghostAspect = undefined;
	}
}
