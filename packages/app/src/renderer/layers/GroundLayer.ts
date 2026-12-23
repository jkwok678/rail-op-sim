import { Container, Graphics } from "pixi.js";

export interface GroundLayerOptions {
	/** why: a getter is re-read on each redraw so the lines follow the theme. */
	gridColor?: string | (() => string);
	axisColor?: string | (() => string);
	gridAlpha?: number;
	gridWidth?: number;
	showAxes?: boolean;
	/** why: adaptive mode aims for this many screen pixels between lines. */
	targetSpacing?: number;
	/**
	 * why: one line per cell boundary, instead of adaptive `targetSpacing`, so
	 * the visible grid coincides with the placement cells.
	 */
	fixedSpacing?: number;
}

const DEFAULTS: {
	gridColor: string;
	axisColor: string;
	gridAlpha: number;
	gridWidth: number;
	showAxes: boolean;
	targetSpacing: number;
} = {
	gridColor: "#888888",
	axisColor: "#4fb8b2",
	gridAlpha: 0.25,
	gridWidth: 1,
	showAxes: true,
	targetSpacing: 100,
};

function resolve(value: string | (() => string)): string {
	return typeof value === "function" ? value() : value;
}

function niceSpacing(targetPx: number, zoom: number): number {
	const worldTarget = targetPx / zoom;
	const exp = Math.floor(Math.log10(worldTarget));
	const base = worldTarget / 10 ** exp;
	let nice: number;
	if (base < 1.5) nice = 1;
	else if (base < 3.5) nice = 2;
	else if (base < 7.5) nice = 5;
	else nice = 10;
	return nice * 10 ** exp;
}

export interface GroundLayer {
	container: Container;
	redraw: (zoom: number, screenW: number, screenH: number) => void;
}

export function createGroundLayer(options?: GroundLayerOptions): GroundLayer {
	const gridColor = options?.gridColor ?? DEFAULTS.gridColor;
	const axisColor = options?.axisColor ?? DEFAULTS.axisColor;
	const gridAlpha = options?.gridAlpha ?? DEFAULTS.gridAlpha;
	const gridWidth = options?.gridWidth ?? DEFAULTS.gridWidth;
	const showAxes = options?.showAxes ?? DEFAULTS.showAxes;
	const targetSpacing = options?.targetSpacing ?? DEFAULTS.targetSpacing;
	const fixedSpacing = options?.fixedSpacing;

	// why: closer than this, fixed-cell lines smear into a solid fill.
	const MIN_SCREEN_SPACING = 4;

	const layer = new Container();
	layer.label = "ground-layer";

	const gridGfx = new Graphics();
	layer.addChild(gridGfx);

	const axesGfx = new Graphics();
	if (showAxes) {
		layer.addChild(axesGfx);
	}

	function redraw(zoom: number, screenW: number, screenH: number): void {
		const world = layer.parent;
		if (!world) return;

		const wx = world.position.x;
		const wy = world.position.y;

		const extraScreens = 1;
		const left = (0 - wx - screenW * extraScreens) / zoom;
		const right = (screenW - wx + screenW * extraScreens) / zoom;
		const top = (0 - wy - screenH * extraScreens) / zoom;
		const bottom = (screenH - wy + screenH * extraScreens) / zoom;

		const spacing = fixedSpacing ?? niceSpacing(targetSpacing, zoom);
		// why: half a cell puts integer grid coordinates on cell centres, between the lines.
		const offset = fixedSpacing !== undefined ? spacing / 2 : 0;

		gridGfx.clear();
		if (fixedSpacing === undefined || spacing * zoom >= MIN_SCREEN_SPACING) {
			const startX = Math.floor((left - offset) / spacing) * spacing + offset;
			for (let x = startX; x <= right; x += spacing) {
				gridGfx.moveTo(x, top);
				gridGfx.lineTo(x, bottom);
			}
			const startY = Math.floor((top - offset) / spacing) * spacing + offset;
			for (let y = startY; y <= bottom; y += spacing) {
				gridGfx.moveTo(left, y);
				gridGfx.lineTo(right, y);
			}
			gridGfx.stroke({
				width: gridWidth,
				color: resolve(gridColor),
				alpha: gridAlpha,
			});
		}

		if (!showAxes) return;
		axesGfx.clear();
		axesGfx.moveTo(left, 0);
		axesGfx.lineTo(right, 0);
		axesGfx.moveTo(0, top);
		axesGfx.lineTo(0, bottom);
		axesGfx.stroke({
			width: gridWidth * 2,
			color: resolve(axisColor),
			alpha: Math.min(1, gridAlpha * 2.5),
		});
	}

	return { container: layer, redraw };
}
