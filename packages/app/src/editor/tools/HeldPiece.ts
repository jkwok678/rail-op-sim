import {
	areaOfPiece,
	countPieces,
	deserializeMap,
	isInArea,
	Map as Map_,
	type MapArea,
	type MapPiece,
	type Point,
	type Turn,
	turnPiece,
	turnPoint,
} from "@rail-op-sim/shared";
import { Container, Graphics } from "pixi.js";
import type { GridCell, ToolContext } from "#/editor/tools/Tool";
import { gridToWorld } from "#/lib/grid";
import { normalizeCssColor } from "#/lib/svgColors";
import {
	dashedAreaOutline,
	GESTURE_INVALID_COLOR,
	GESTURE_OUTLINE_WIDTH,
	GESTURE_START_COLOR,
} from "#/renderer/gestureOverlay";
import { createElementLayer } from "#/renderer/layers/ElementLayer";
import { createPictureLayer } from "#/renderer/layers/PictureLayer";
import { createTextLayer } from "#/renderer/layers/TextLayer";
import { createTrackLayer } from "#/renderer/layers/TrackLayer";

const PIECE_ALPHA = 0.5;
/** why: how much of the original goes while its cut is held. */
const DIMMING = 0.65;

export interface PickUp {
	piece: MapPiece;
	/** why: its bottom left cell, where it is shown until the pointer is on the map. */
	at: Point;
	/** why: null for a copy, which leaves the original where it is. */
	original: MapArea | null;
}

/** why: from the bottom left cell of the piece. */
function grabbedCell({ piece, at }: PickUp, pointer: GridCell | null): Point {
	if (pointer && isInArea(areaOfPiece(piece, at), pointer.gx, pointer.gy)) {
		return { x: pointer.gx - at.x, y: pointer.gy - at.y };
	}
	return { x: Math.floor(piece.width / 2), y: Math.floor(piece.height / 2) };
}

/** why: the canvas is transparent, so erasing part of what is drawn dims it in either theme. */
function dimmed(area: MapArea): Graphics {
	const { x, y } = gridToWorld(area.left - 0.5, area.top + 0.5);
	const { x: right, y: bottom } = gridToWorld(
		area.right + 0.5,
		area.bottom - 0.5,
	);
	const gfx = new Graphics()
		.rect(x, y, right - x, bottom - y)
		.fill({ color: 0xffffff, alpha: DIMMING });
	gfx.blendMode = "erase";
	return gfx;
}

/** why: a piece that follows the pointer, drawn from a map of its own by the layers that draw the railway. */
export class HeldPiece {
	piece: MapPiece;
	/** why: a turned cut put down where it came from still changes the map. */
	turned = false;
	readonly original: MapArea | null;

	private readonly map = new Map_();
	private readonly layers;
	private readonly pictures = createPictureLayer();
	private readonly container = new Container({ label: "held-piece" });
	private readonly follower = new Container();
	private readonly outline = new Graphics();
	private grabbed: Point;
	private at: Point;

	constructor(
		private readonly ctx: ToolContext,
		pickUp: PickUp,
	) {
		const pointer = ctx.pointerCell();
		this.piece = pickUp.piece;
		this.original = pickUp.original;
		this.at = pickUp.at;
		this.grabbed = grabbedCell(pickUp, pointer);
		if (pointer) this.at = this.placeUnder(pointer);

		deserializeMap(this.piece.contents, this.map);
		const track = createTrackLayer(ctx.textures);
		const element = createElementLayer(ctx.textures);
		const text = createTextLayer(() => normalizeCssColor("var(--foreground)"));
		this.layers = [track, element, text];

		const art = new Container({ alpha: PIECE_ALPHA });
		art.addChild(
			this.pictures.container,
			element.underlay,
			track.container,
			element.container,
			text.container,
		);
		this.follower.addChild(art, this.outline);
		if (this.original) this.container.addChild(dimmed(this.original));
		this.container.addChild(this.follower);
		ctx.world.addChild(this.container);
		this.redraw();
		this.show();
	}

	areaUnder(cell: GridCell): MapArea {
		return areaOfPiece(this.piece, this.placeUnder(cell));
	}

	holdAt(cell: GridCell): void {
		const at = this.placeUnder(cell);
		if (at.x === this.at.x && at.y === this.at.y) return;
		this.at = at;
		this.show();
	}

	/** why: about the grabbed cell, so the same part of the piece stays under the pointer. */
	turn(turn: Turn): void {
		const { piece, grabbed, at } = this;
		this.piece = turnPiece(piece, turn);
		this.grabbed = turnPoint(grabbed, piece, turn);
		this.at = {
			x: at.x + grabbed.x - this.grabbed.x,
			y: at.y + grabbed.y - this.grabbed.y,
		};
		this.turned = true;
		this.map.clearAll();
		deserializeMap(this.piece.contents, this.map);
		this.redraw();
		this.show();
	}

	redraw(): void {
		this.pictures.sync(this.map);
		for (const layer of this.layers) {
			layer.clear();
			layer.sync(this.map);
		}
	}

	destroy(): void {
		// why: only the layer can free the images it decoded.
		this.pictures.destroy();
		this.container.destroy({ children: true });
	}

	private placeUnder(cell: GridCell): Point {
		return { x: cell.gx - this.grabbed.x, y: cell.gy - this.grabbed.y };
	}

	private show(): void {
		const { width, height } = this.piece;
		const replaced = countPieces(
			this.ctx.map,
			areaOfPiece(this.piece, this.at),
			this.original,
		);
		const { x, y } = gridToWorld(this.at.x, this.at.y);
		this.follower.position.set(x, y);
		this.outline.clear();
		dashedAreaOutline(this.outline, areaOfPiece(this.piece, { x: 0, y: 0 }));
		this.outline.stroke({
			color: replaced > 0 ? GESTURE_INVALID_COLOR : GESTURE_START_COLOR,
			width: GESTURE_OUTLINE_WIDTH,
		});
		this.ctx.stores.editor.getState().setHeldPiece({
			moving: this.original !== null,
			width,
			height,
			replaced,
		});
	}
}
