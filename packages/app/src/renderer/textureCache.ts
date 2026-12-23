import { Texture } from "pixi.js";
import { art } from "#/assets/art";
import { debugLog } from "#/lib/debugLogger";
import { type ColorMap, recolorSvg, SOURCE_FILLS } from "#/lib/svgColors";
import { trackArtFile } from "#/lib/svgMap";
import { svgToCanvas } from "#/lib/svgToCanvas";

/**
 * why: a multiplicative tint against the light theme's near-black rail would
 * swallow a status colour, so every fill is replaced outright.
 */
const flatColorMap = (color: string): ColorMap =>
	Object.fromEntries(Object.values(SOURCE_FILLS).map((fill) => [fill, color]));

/**
 * why: tiles and the ghost share one baked texture per art file, so a layout
 * does not re-parse an SVG per cell. setTheme drops the bakes.
 */
export interface TextureCache {
	get(subtype: string, aspect?: number): Texture | null;
	getColored(subtype: string, color: string, aspect?: number): Texture | null;
	getFile(filename: string): Texture | null;
	setTheme(themeKey: string, colorMap: ColorMap): void;
	destroy(): void;
}

function bake(svg: string, colorMap: ColorMap): Texture {
	const canvas = svgToCanvas(recolorSvg(svg, colorMap), 2);
	// why: Pixi would hand every cache the same texture for a canvas, and the first cache destroyed would blank the others.
	const texture = Texture.from(canvas, true);
	texture.source.scaleMode = "nearest";
	return texture;
}

export function createTextureCache(
	themeKey: string,
	colorMap: ColorMap,
): TextureCache {
	const baked = new Map<string, Texture>();

	let currentTheme = themeKey;
	let currentColorMap = colorMap;

	const bakedOnce = (
		filename: string,
		variant: string,
		colors: () => ColorMap,
	): Texture | null => {
		const key = `${variant}:${filename}`;
		const existing = baked.get(key);
		if (existing) return existing;

		const svg = art.get(filename);
		if (svg === undefined) {
			debugLog("textureCache", `no art file called ${filename}`);
			return null;
		}
		const texture = bake(svg, colors());
		baked.set(key, texture);
		return texture;
	};

	const getFile = (filename: string): Texture | null =>
		bakedOnce(filename, currentTheme, () => currentColorMap);

	const dropBakes = (): void => {
		for (const texture of baked.values()) texture.destroy(true);
		baked.clear();
	};

	return {
		getFile,

		get(subtype, aspect) {
			const filename = trackArtFile(subtype, aspect);
			return filename === null ? null : getFile(filename);
		},

		getColored(subtype, color, aspect) {
			const filename = trackArtFile(subtype, aspect);
			if (filename === null) return null;
			// why: a flat-colour bake is theme-independent, so it is kept under its colour.
			return bakedOnce(filename, color, () => flatColorMap(color));
		},

		setTheme(nextTheme, nextColorMap) {
			debugLog("textureCache", `setTheme: ${currentTheme} → ${nextTheme}`);
			currentTheme = nextTheme;
			currentColorMap = nextColorMap;
			dropBakes();
		},

		destroy() {
			debugLog("textureCache", "destroy");
			dropBakes();
		},
	};
}
