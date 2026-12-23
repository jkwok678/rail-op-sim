import type { TrainView } from "@rail-op-sim/shared";
import { Container, Graphics, Text, type TextStyleOptions } from "pixi.js";
import { CELL_SIZE } from "#/lib/grid";
import {
	labelAnchor,
	type Point,
	pathTail,
	topLeft,
	trainColor,
	trainPaths,
} from "#/renderer/operateGeometry";

const BODY_WIDTH = CELL_SIZE * 0.42;
const FONT_SIZE = CELL_SIZE * 0.36;
const PLATE_PADDING = CELL_SIZE * 0.12;
// why: the headcode font is monospaced, so its width is known without measuring, which needs a canvas.
const GLYPH_WIDTH = FONT_SIZE * 0.6;

export interface TrainLayer {
	container: Container;
	draw(trains: readonly TrainView[]): void;
	showLongRefs(shown: boolean): void;
}

const HEADCODE_STYLE = {
	fontFamily: "JetBrains Mono Variable, monospace",
	fontSize: FONT_SIZE,
	fontWeight: "bold",
	fill: 0x0f172a,
} satisfies TextStyleOptions;

/** why: this one lies on the map, not on a plate, so a light outline keeps it readable on the dark theme too. */
const LONG_REF_STYLE = {
	...HEADCODE_STYLE,
	stroke: { color: 0xf8fafc, width: 3, join: "round" },
} satisfies TextStyleOptions;

interface TrainTexts {
	container: Container;
	place(trainId: number, text: string): Text;
	/** why: a train that has gone, or has nothing to say now, was not placed since the last call. */
	dropUnplaced(): void;
}

function createTrainTexts(
	style: TextStyleOptions,
	anchor: { x: number; y: number },
): TrainTexts {
	const container = new Container();
	const texts = new Map<number, Text>();
	const placed = new Set<number>();
	return {
		container,
		place(trainId, content) {
			placed.add(trainId);
			let text = texts.get(trainId);
			if (!text) {
				text = new Text({ text: content, style, anchor });
				texts.set(trainId, text);
				container.addChild(text);
			}
			text.text = content;
			return text;
		},
		dropUnplaced() {
			for (const [id, text] of texts) {
				if (placed.has(id)) continue;
				text.destroy();
				texts.delete(id);
			}
			placed.clear();
		},
	};
}

function strokePolyline(
	bodies: Graphics,
	points: readonly { x: number; y: number }[],
	color: number,
): void {
	const [first, ...rest] = points;
	if (!first) return;
	bodies.moveTo(first.x, first.y);
	for (const p of rest) bodies.lineTo(p.x, p.y);
	bodies.stroke({ width: BODY_WIDTH, color, cap: "butt", join: "miter" });
}

/** why: the plate is the body colour so the headcode stays readable on a short train. */
function drawHeadcodePlate(
	bodies: Graphics,
	train: TrainView,
	anchor: { x: number; y: number; angle: number },
): void {
	const half = (train.headcode.length * GLYPH_WIDTH + PLATE_PADDING) / 2;
	const ux = Math.cos(anchor.angle) * half;
	const uy = Math.sin(anchor.angle) * half;
	const nx = -Math.sin(anchor.angle) * (BODY_WIDTH / 2);
	const ny = Math.cos(anchor.angle) * (BODY_WIDTH / 2);
	bodies
		.poly([
			anchor.x - ux - nx,
			anchor.y - uy - ny,
			anchor.x + ux - nx,
			anchor.y + uy - ny,
			anchor.x + ux + nx,
			anchor.y + uy + ny,
			anchor.x - ux + nx,
			anchor.y - uy + ny,
		])
		.fill({ color: trainColor(train) });
	if (train.signallerControl) {
		bodies.stroke({ width: 2, color: 0xd97706 });
	}
	if (train.reminder !== null) {
		bodies
			.circle(anchor.x + ux - nx * 0.65, anchor.y + uy - ny * 0.65, 3)
			.fill({ color: 0x0284c7 });
	}
}

export function createTrainLayer(): TrainLayer {
	// why: a train moves on nearly every update, so its own group spares the track from being rebuilt with it.
	const container = new Container({ isRenderGroup: true });
	container.label = "trains";
	const bodies = new Graphics();
	const headcodes = createTrainTexts(HEADCODE_STYLE, { x: 0.5, y: 0.5 });
	const longRefs = createTrainTexts(LONG_REF_STYLE, { x: 0, y: 1 });
	container.addChild(bodies, headcodes.container, longRefs.container);
	let longRefsShown = false;
	let drawn: readonly TrainView[] = [];

	const drawLongRef = (train: TrainView, pieces: Point[][]): void => {
		if (!train.longServiceRef) return;
		const corner = topLeft(pieces);
		if (!corner) return;
		longRefs
			.place(train.id, train.longServiceRef)
			.position.set(corner.x, corner.y - BODY_WIDTH / 2);
	};

	const drawTrain = (train: TrainView): void => {
		// why: a train mid-hop is two pieces, so nothing is drawn across the map between them.
		const pieces = trainPaths(train).filter((p) => p.length >= 2);
		if (pieces.length === 0) return;
		const color = trainColor(train);
		for (const points of pieces) strokePolyline(bodies, points, color);

		const anchor = labelAnchor(pieces);
		if (!anchor) return;
		const text = headcodes.place(train.id, train.headcode);
		text.position.set(anchor.x, anchor.y);
		text.rotation = anchor.angle;
		drawHeadcodePlate(bodies, train, anchor);
		if (longRefsShown) drawLongRef(train, pieces);

		const head = pieces.at(-1);
		if (head)
			strokePolyline(bodies, pathTail(head, BODY_WIDTH * 0.35), 0xdc2626);
	};

	const draw = (trains: readonly TrainView[]): void => {
		drawn = trains;
		bodies.clear();
		for (const train of trains) drawTrain(train);
		headcodes.dropUnplaced();
		if (longRefsShown) longRefs.dropUnplaced();
	};

	return {
		container,
		draw,
		showLongRefs(shown) {
			if (shown === longRefsShown) return;
			longRefsShown = shown;
			// why: a paused session sends no update that would draw them.
			if (shown) draw(drawn);
			else longRefs.dropUnplaced();
		},
	};
}
