import {
	linkOffset,
	type Map as Map_,
	type PreferredDirection,
	resolvePathDirections,
	type Track,
} from "@rail-op-sim/shared";
import { Container, Graphics } from "pixi.js";
import { debugLog } from "#/lib/debugLogger";
import { CELL_SIZE, gridToWorld } from "#/lib/grid";
import {
	type Coord,
	createEndpointOutlines,
	GESTURE_PREVIEW_COLOR,
	GESTURE_PREVIEW_ERASE_COLOR,
} from "#/renderer/gestureOverlay";

const LEG_ONEWAY_COLOR = 0x22c55e;
const LEG_BIDIR_COLOR = 0xa855f7;
const ARROW_COLOR = 0x166534;
const BIDIR_ARROW_COLOR = 0x6b21a8;

/**
 * why: the art draws rails 2px wide in a 16px viewBox, so this covers a rail
 * with a little to spare.
 */
const LEG_WIDTH = CELL_SIZE * 0.16;

const MARKER_OFFSET = CELL_SIZE * 0.32;
const ARROW_SIZE = CELL_SIZE * 0.16;

export interface DirectionLayer {
	container: Container;
	sync(map: Map_): void;
	/** why: erasing paints the outline red before the second click, so the gesture shows it will remove. */
	setSelection(coord: Coord | null, erasing?: boolean): void;
	/**
	 * why: a null path with an end means unreachable, and a null end clears the
	 * preview; only the legs that would change are drawn.
	 */
	setRoutePreview(map: Map_, path: Track[] | null, end: Coord | null): void;
	destroy(): void;
}

/**
 * why: legs are stroked from link geometry rather than baked into the sprite,
 * because a flat recolour would wash an unset spur the same colour as the route.
 */
export function createDirectionLayer(): DirectionLayer {
	const container = new Container();
	container.label = "direction-layer";
	container.visible = false;

	// why: one-way, then two-way, so a shared half-cell reads purple, then the preview, arrows, and outlines.
	const legOneWayGfx = new Graphics();
	container.addChild(legOneWayGfx);

	const legBidirGfx = new Graphics();
	container.addChild(legBidirGfx);

	const previewGfx = new Graphics();
	container.addChild(previewGfx);

	// why: arrows are split by colour so each batch can be filled in one pass.
	const arrowGfx = new Graphics();
	container.addChild(arrowGfx);

	const bidirArrowGfx = new Graphics();
	container.addChild(bidirArrowGfx);

	const outlineGfx = new Graphics();
	container.addChild(outlineGfx);

	// why: the shared outlines, so a pick reads the same as in the section and link tools.
	const outlines = createEndpointOutlines(outlineGfx);

	/** why: grid +Y is up and world +Y is down, so the y component is flipped. */
	const linkWorldVec = (link: number): { x: number; y: number } => {
		const [dx, dy] = linkOffset(link);
		const len = Math.hypot(dx, dy) || 1;
		return { x: dx / len, y: -dy / len };
	};

	/**
	 * why: raw link offsets, not a unit vector, so a diagonal reaches the cell
	 * corner.
	 */
	const linkEdgePoint = (
		cx: number,
		cy: number,
		link: number,
	): { x: number; y: number } => {
		const [dx, dy] = linkOffset(link);
		const half = CELL_SIZE / 2;
		return { x: cx + dx * half, y: cy - dy * half };
	};

	function drawLeg(
		gfx: Graphics,
		cx: number,
		cy: number,
		entry: number,
		exit: number,
		color: number,
	): void {
		const from = linkEdgePoint(cx, cy, entry);
		const to = linkEdgePoint(cx, cy, exit);
		gfx.moveTo(from.x, from.y);
		gfx.lineTo(cx, cy);
		gfx.lineTo(to.x, to.y);
		gfx.stroke({ color, width: LEG_WIDTH, cap: "round", join: "round" });
	}

	function drawArrow(
		gfx: Graphics,
		cx: number,
		cy: number,
		entry: number,
		exit: number,
	): void {
		const entryVec = linkWorldVec(entry);
		const exitVec = linkWorldVec(exit);

		// why: travel is the chord from the entry edge toward the exit, not either link alone.
		let dirX = exitVec.x - entryVec.x;
		let dirY = exitVec.y - entryVec.y;
		const dirLen = Math.hypot(dirX, dirY) || 1;
		dirX /= dirLen;
		dirY /= dirLen;

		const perpX = -dirY;
		const perpY = dirX;

		const px = cx + entryVec.x * MARKER_OFFSET;
		const py = cy + entryVec.y * MARKER_OFFSET;

		const tipX = px + dirX * ARROW_SIZE;
		const tipY = py + dirY * ARROW_SIZE;
		const b1X = px - dirX * ARROW_SIZE * 0.5 + perpX * ARROW_SIZE * 0.7;
		const b1Y = py - dirY * ARROW_SIZE * 0.5 + perpY * ARROW_SIZE * 0.7;
		const b2X = px - dirX * ARROW_SIZE * 0.5 - perpX * ARROW_SIZE * 0.7;
		const b2Y = py - dirY * ARROW_SIZE * 0.5 - perpY * ARROW_SIZE * 0.7;

		gfx.moveTo(tipX, tipY);
		gfx.lineTo(b1X, b1Y);
		gfx.lineTo(b2X, b2Y);
		gfx.closePath();
	}

	function sync(map: Map_): void {
		legOneWayGfx.clear();
		legBidirGfx.clear();
		arrowGfx.clear();
		bidirArrowGfx.clear();

		let legs = 0;
		let bidirLegs = 0;
		map.forEachTrack((track) => {
			if (!track.hasPreferredDirection()) return;

			const { x, y } = gridToWorld(track.getLocationX(), track.getLocationY());

			// why: each leg is shaded by its own route, so a one-way spur stays green beside a two-way straight.
			for (const pair of track.getPreferredDirections()) {
				legs++;
				const twoWay = track.isDirectionMirrored(pair);
				if (twoWay) bidirLegs++;
				// why: the two strokes of a mirrored pair coincide, so both are drawn and only the arrows distinguish them.
				drawLeg(
					twoWay ? legBidirGfx : legOneWayGfx,
					x,
					y,
					pair.entry,
					pair.exit,
					twoWay ? LEG_BIDIR_COLOR : LEG_ONEWAY_COLOR,
				);
				drawArrow(
					twoWay ? bidirArrowGfx : arrowGfx,
					x,
					y,
					pair.entry,
					pair.exit,
				);
			}
		});
		arrowGfx.fill({ color: ARROW_COLOR });
		bidirArrowGfx.fill({ color: BIDIR_ARROW_COLOR });

		debugLog("directionLayer", `sync — ${legs} legs (${bidirLegs} two-way)`);
	}

	function setSelection(coord: Coord | null, eraseMode = false): void {
		// why: a cleared start ends the gesture, so the route preview goes with it.
		if (!coord) previewGfx.clear();
		outlines.setStart(coord, eraseMode);
	}

	function setRoutePreview(
		map: Map_,
		path: Track[] | null,
		end: Coord | null,
	): void {
		previewGfx.clear();
		outlines.setEnd(end, path !== null);

		if (end && path) {
			// why: only the legs the gesture would assign are drawn, so a switch's untouched spur is not implied.
			const legs: (PreferredDirection | null)[] = resolvePathDirections(
				map,
				path,
			);
			for (const [i, track] of path.entries()) {
				const leg = legs[i];
				if (!leg) continue;
				const { x, y } = gridToWorld(
					track.getLocationX(),
					track.getLocationY(),
				);
				drawLeg(
					previewGfx,
					x,
					y,
					leg.entry,
					leg.exit,
					outlines.isErasing()
						? GESTURE_PREVIEW_ERASE_COLOR
						: GESTURE_PREVIEW_COLOR,
				);
			}
		}
	}

	function destroy(): void {
		container.destroy({ children: true });
	}

	return { container, sync, setSelection, setRoutePreview, destroy };
}
