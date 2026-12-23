import type { Map as Map_, MapArea } from "@rail-op-sim/shared";
import { Container, Graphics, type Sprite } from "pixi.js";
import { gridToWorld } from "#/lib/grid";
import {
	type Coord,
	createEndpointOutlines,
	dashedAreaOutline,
	dashedLine,
	GESTURE_OUTLINE_WIDTH,
	GESTURE_PREVIEW_COLOR,
	GESTURE_START_COLOR,
	queueCellRect,
	STATE_CONNECTOR_ALPHA,
	STATE_CONNECTOR_WIDTH,
	STATE_FILL_ALPHA,
	STATE_INCOMPLETE_COLOR,
	STATE_OK_COLOR,
	STATE_OUTLINE_ALPHA,
	STATE_OUTLINE_WIDTH,
	strokeCellOutline,
} from "#/renderer/gestureOverlay";
import { makeTrackSprite } from "#/renderer/layers/TrackLayer";
import type { TextureCache } from "#/renderer/textureCache";

const SECTION_TRACK_COLOR = "#a855f7";
/** why: translucent so the speed and length colours underneath stay readable. */
const SECTION_TRACK_ALPHA = 0.55;
const PREVIEW_WIDTH = 3;

export interface LinkHighlightLayer {
	container: Container;
	/** why: apart from the container, because showing that also shows the wash over linked track. */
	selection: Container;
	setElementSelection(coord: Coord | null): void;
	setAreaSelection(area: MapArea | null): void;
	sync(map: Map_): void;
	syncSelection(map: Map_): void;
	setLinkPreview(map: Map_, hovered: Coord | null): void;
	/**
	 * why: an empty route with only a start is the pending first click, outlined
	 * without a tint.
	 */
	highlightSection(
		map: Map_,
		coords: Coord[],
		start: Coord | null,
		end: Coord | null,
	): void;
	/**
	 * why: a null path with an end is unreachable, and a null end clears the
	 * stroke but leaves the pending start.
	 */
	setSectionPreview(coords: Coord[] | null, end: Coord | null): void;
	/**
	 * why: the tint sits above the track and would hide speed and length
	 * colours, so it is dropped once the edit is applied.
	 */
	setSectionRouteVisible(visible: boolean): void;
	/** why: the tint is drawn from the same art as the track, so it follows a change to that art. */
	redrawSectionRoute(): void;
	clearSectionHighlight(): void;
}

/**
 * why: paired and unpaired portals are a standing green and red wash, and the
 * link tool outlines a pick instead of shading the cell so that wash stays
 * visible.
 */
export function createLinkHighlightLayer(
	cache: TextureCache,
): LinkHighlightLayer {
	const container = new Container();
	container.label = "link-highlight-layer";
	container.visible = false;

	const gfx = new Graphics();
	container.addChild(gfx);

	// why: the tint sits under the outlines and stays translucent so speed and length colours show through.
	const sectionContainer = new Container();
	sectionContainer.label = "section-route";
	sectionContainer.alpha = SECTION_TRACK_ALPHA;
	container.addChild(sectionContainer);

	const sectionPreviewGfx = new Graphics();
	container.addChild(sectionPreviewGfx);

	const linkPreviewGfx = new Graphics();
	container.addChild(linkPreviewGfx);

	// why: outlines are last so a pick is never buried under a tint or a preview stroke.
	const sectionOutlineGfx = new Graphics();
	container.addChild(sectionOutlineGfx);

	const linkOutlineGfx = new Graphics();
	container.addChild(linkOutlineGfx);

	// why: separate outline state means switching tools cannot leave one gesture's endpoints in the other.
	const sectionOutlines = createEndpointOutlines(sectionOutlineGfx);
	const linkOutlines = createEndpointOutlines(linkOutlineGfx);

	const elementSelectionGfx = new Graphics();
	elementSelectionGfx.label = "element-selection";
	const elementOutline = createEndpointOutlines(elementSelectionGfx);

	const areaSelectionGfx = new Graphics();
	areaSelectionGfx.label = "area-selection";

	const selection = new Container();
	selection.label = "selection";
	selection.addChild(elementSelectionGfx, areaSelectionGfx);

	const sectionSprites: {
		sprite: Sprite;
		subtype: string;
		aspect: number | undefined;
	}[] = [];

	const sectionTexture = (subtype: string, aspect: number | undefined) =>
		cache.getColored(subtype, SECTION_TRACK_COLOR, aspect);

	function sync(map: Map_): void {
		gfx.clear();

		const report = map.getLinkedTrackReport();

		const pairedCells: Coord[] = [];
		for (const pair of report.pairedPairs) {
			for (const track of [pair.a, pair.b]) {
				pairedCells.push({
					gx: track.getLocationX(),
					gy: track.getLocationY(),
				});
			}
		}
		const unpairedCells: Coord[] = report.unpairedTracks.map((t) => ({
			gx: t.getLocationX(),
			gy: t.getLocationY(),
		}));

		// why: the wash uses the same inset as a gesture pick, so the pick lands on the state it changes, and one fill per colour.
		for (const c of pairedCells) queueCellRect(gfx, c);
		gfx.fill({ color: STATE_OK_COLOR, alpha: STATE_FILL_ALPHA });

		for (const c of unpairedCells) queueCellRect(gfx, c);
		gfx.fill({ color: STATE_INCOMPLETE_COLOR, alpha: STATE_FILL_ALPHA });

		for (const c of pairedCells) {
			strokeCellOutline(gfx, c, STATE_OK_COLOR, {
				width: STATE_OUTLINE_WIDTH,
				alpha: STATE_OUTLINE_ALPHA,
			});
		}
		for (const c of unpairedCells) {
			strokeCellOutline(gfx, c, STATE_INCOMPLETE_COLOR, {
				width: STATE_OUTLINE_WIDTH,
				alpha: STATE_OUTLINE_ALPHA,
			});
		}

		// why: a made pairing is a solid line, against the dashed line of one that has not been made.
		for (const pair of report.pairedPairs) {
			const a = gridToWorld(pair.a.getLocationX(), pair.a.getLocationY());
			const b = gridToWorld(pair.b.getLocationX(), pair.b.getLocationY());
			gfx.moveTo(a.x, a.y);
			gfx.lineTo(b.x, b.y);
		}
		gfx.stroke({
			color: STATE_OK_COLOR,
			alpha: STATE_CONNECTOR_ALPHA,
			width: STATE_CONNECTOR_WIDTH,
		});
	}

	function syncSelection(map: Map_): void {
		const selected = map.getLinkedTrack1();
		if (!selected) {
			linkPreviewGfx.clear();
			linkOutlines.setStart(null);
			return;
		}
		linkOutlines.setStart({
			gx: selected.getLocationX(),
			gy: selected.getLocationY(),
		});
	}

	function setLinkPreview(map: Map_, hovered: Coord | null): void {
		linkPreviewGfx.clear();

		const selected = map.getLinkedTrack1();
		if (!selected || !hovered) {
			linkOutlines.setEnd(null);
			return;
		}

		const target = map.getTrackAt(hovered.gx, hovered.gy);
		// why: pairing needs a second, different portal; anything else cannot complete the gesture.
		const pairable =
			target !== null && target.data.kind === "linked" && target !== selected;
		linkOutlines.setEnd(hovered, pairable);
		if (!pairable) return;

		const a = gridToWorld(selected.getLocationX(), selected.getLocationY());
		const b = gridToWorld(hovered.gx, hovered.gy);
		dashedLine(linkPreviewGfx, a.x, a.y, b.x, b.y);
		linkPreviewGfx.stroke({
			color: GESTURE_PREVIEW_COLOR,
			width: PREVIEW_WIDTH,
			cap: "round",
		});
	}

	function clearSectionSprites(): void {
		for (const { sprite } of sectionSprites) {
			sectionContainer.removeChild(sprite);
			sprite.destroy(); // why: the texture is shared and cached, so only the sprite goes.
		}
		sectionSprites.length = 0;
	}

	function highlightSection(
		map: Map_,
		coords: Coord[],
		start: Coord | null,
		end: Coord | null,
	): void {
		clearSectionSprites();
		sectionContainer.visible = true;
		// why: a committed selection replaces the hover preview.
		sectionPreviewGfx.clear();

		for (const c of coords) {
			const track = map.getTrackAt(c.gx, c.gy);
			if (!track) continue;
			const aspect = track.getAspect() >= 0 ? track.getAspect() : undefined;
			const { subtype } = track.data;
			const texture = sectionTexture(subtype, aspect);
			if (!texture) continue;
			const sprite = makeTrackSprite(texture, c.gx, c.gy);
			sectionContainer.addChild(sprite);
			sectionSprites.push({ sprite, subtype, aspect });
		}

		sectionOutlines.setStart(start);
		sectionOutlines.setEnd(end, true);
	}

	function strokeSectionPreview(coords: readonly Coord[]): void {
		const [first, ...rest] = coords;
		if (!first || rest.length === 0) return;
		// why: a stroke through cell centres, not a per-cell recolour, because that tint is too expensive to rebuild on every pointer move.
		const start = gridToWorld(first.gx, first.gy);
		sectionPreviewGfx.moveTo(start.x, start.y);
		for (const c of rest) {
			const { x, y } = gridToWorld(c.gx, c.gy);
			sectionPreviewGfx.lineTo(x, y);
		}
		sectionPreviewGfx.stroke({
			color: GESTURE_PREVIEW_COLOR,
			width: PREVIEW_WIDTH,
			cap: "round",
			join: "round",
		});
	}

	function setSectionPreview(coords: Coord[] | null, end: Coord | null): void {
		sectionPreviewGfx.clear();
		sectionOutlines.setEnd(end, coords !== null);
		if (end && coords) strokeSectionPreview(coords);
	}

	function setSectionRouteVisible(visible: boolean): void {
		sectionContainer.visible = visible;
	}

	function redrawSectionRoute(): void {
		for (const { sprite, subtype, aspect } of sectionSprites) {
			const texture = sectionTexture(subtype, aspect);
			if (texture) sprite.texture = texture;
		}
	}

	function clearSectionHighlight(): void {
		sectionOutlines.clear();
		sectionPreviewGfx.clear();
		clearSectionSprites();
	}

	function setAreaSelection(area: MapArea | null): void {
		areaSelectionGfx.clear();
		if (!area) return;
		dashedAreaOutline(areaSelectionGfx, area);
		areaSelectionGfx.stroke({
			color: GESTURE_START_COLOR,
			width: GESTURE_OUTLINE_WIDTH,
		});
	}

	return {
		container,
		selection,
		setElementSelection: (coord) => elementOutline.setStart(coord),
		setAreaSelection,
		sync,
		syncSelection,
		setLinkPreview,
		highlightSection,
		setSectionPreview,
		setSectionRouteVisible,
		redrawSectionRoute,
		clearSectionHighlight,
	};
}
