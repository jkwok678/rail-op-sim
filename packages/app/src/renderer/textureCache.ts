import { SignalAspect } from "@rail-op-sim/shared";
import { Texture } from "pixi.js";
import { debugLog } from "#/lib/debugLogger";
import { type ColorMap, recolorSvg, SOURCE_FILLS } from "#/lib/svgColors";
import { loadRawSvg, loadRawSvgByFilename, SHUNT_SVG_MAP } from "#/lib/svgMap";
import { svgToCanvas } from "#/lib/svgToCanvas";

const SHUNT_PREFIX = "shunt:";

/** why: a filename would collide with a subtype key, so file loads use their own prefix. */
const FILE_PREFIX = "file:";

/**
 * why: a multiplicative tint against the light theme's near-black rail would
 * swallow a status colour, so every fill is replaced outright.
 */
const flatColorMap = (color: string): ColorMap =>
	Object.fromEntries(Object.values(SOURCE_FILLS).map((fill) => [fill, color]));

/**
 * why: tiles and the ghost share one baked texture per subtype, so a layout
 * does not re-parse an SVG per cell. setTheme drops the bakes; get is only
 * valid after preload.
 */
export interface TextureCache {
	/** why: a signal's shunt variant is fetched with the subtype, so get() can return it without a second preload. */
	preload(subtypes: string[]): Promise<void>;
	get(subtype: string, aspect?: number): Texture | null;
	getColored(subtype: string, color: string, aspect?: number): Texture | null;
	preloadFiles(filenames: readonly string[]): Promise<void>;
	getFile(filename: string): Texture | null;
	setTheme(themeKey: string, colorMap: ColorMap): void;
	destroy(): void;
}

export function createTextureCache(
	themeKey: string,
	colorMap: ColorMap,
): TextureCache {
	const raw = new Map<string, string>();
	const baked = new Map<string, Texture>();

	let currentTheme = themeKey;
	let currentColorMap = colorMap;

	const lookupKey = (subtype: string, aspect?: number): string =>
		aspect === SignalAspect.SHUNT ? `${SHUNT_PREFIX}${subtype}` : subtype;

	const bake = (key: string, colorMap = currentColorMap): Texture | null => {
		const svg = raw.get(key);
		if (svg === undefined) return null;

		const recolored = recolorSvg(svg, colorMap);
		const canvas = svgToCanvas(recolored, 2);
		const texture = Texture.from(canvas);
		texture.source.scaleMode = "nearest";
		return texture;
	};

	const isSignalSubtype = (s: string): boolean => s in SHUNT_SVG_MAP;

	return {
		async preload(subtypes) {
			debugLog("textureCache", `preload started — ${subtypes.length} subtypes`);
			let loaded = 0;
			let failed = 0;

			const keysToLoad = new Set<string>();
			for (const subtype of subtypes) {
				keysToLoad.add(subtype);
				if (isSignalSubtype(subtype)) {
					keysToLoad.add(`${SHUNT_PREFIX}${subtype}`);
				}
			}

			await Promise.all(
				Array.from(keysToLoad).map(async (key) => {
					if (raw.has(key)) return;
					try {
						let svg: string;
						if (key.startsWith(SHUNT_PREFIX)) {
							const signalSubtype = key.slice(SHUNT_PREFIX.length);
							const filename = SHUNT_SVG_MAP[signalSubtype];
							if (!filename)
								throw new Error(`No shunt SVG mapped for ${signalSubtype}`);
							svg = await loadRawSvgByFilename(filename);
						} else {
							svg = await loadRawSvg(key);
						}
						raw.set(key, svg);
						loaded++;
					} catch (err) {
						failed++;
						console.warn("textureCache: failed to load", key, err);
					}
				}),
			);
			debugLog(
				"textureCache",
				`preload complete — ${loaded} loaded, ${failed} failed, ${raw.size} total in cache`,
			);
		},

		get(subtype, aspect) {
			const key = lookupKey(subtype, aspect);
			const bakedKey = `${currentTheme}:${key}`;
			const existing = baked.get(bakedKey);
			if (existing) return existing;

			const rawSvg = raw.get(key);
			if (rawSvg === undefined) {
				debugLog(
					"textureCache",
					`get("${key}") → miss (raw SVG not preloaded)`,
				);
				return null;
			}

			const texture = bake(key);
			if (texture) {
				baked.set(bakedKey, texture);
			} else {
				debugLog("textureCache", `get("${key}") → bake returned null`);
			}
			return texture;
		},

		async preloadFiles(filenames) {
			await Promise.all(
				filenames.map(async (filename) => {
					const key = `${FILE_PREFIX}${filename}`;
					if (raw.has(key)) return;
					try {
						raw.set(key, await loadRawSvgByFilename(filename));
					} catch (err) {
						console.warn("textureCache: failed to load", filename, err);
					}
				}),
			);
		},

		getFile(filename) {
			const key = `${FILE_PREFIX}${filename}`;
			const bakedKey = `${currentTheme}:${key}`;
			const existing = baked.get(bakedKey);
			if (existing) return existing;
			const texture = bake(key);
			if (texture) baked.set(bakedKey, texture);
			return texture;
		},

		getColored(subtype, color, aspect) {
			const key = lookupKey(subtype, aspect);
			// why: a flat-colour bake is theme-independent, so the key omits the theme.
			const bakedKey = `${color}:${key}`;
			const existing = baked.get(bakedKey);
			if (existing) return existing;

			const texture = bake(key, flatColorMap(color));
			if (texture) {
				baked.set(bakedKey, texture);
			} else {
				debugLog(
					"textureCache",
					`getColored("${key}", ${color}) → miss (raw SVG not preloaded)`,
				);
			}
			return texture;
		},

		setTheme(nextTheme, nextColorMap) {
			debugLog("textureCache", `setTheme: ${currentTheme} → ${nextTheme}`);
			currentTheme = nextTheme;
			currentColorMap = nextColorMap;
			for (const texture of baked.values()) texture.destroy(true);
			baked.clear();
		},

		destroy() {
			debugLog("textureCache", "destroy");
			for (const texture of baked.values()) texture.destroy(true);
			baked.clear();
			raw.clear();
		},
	};
}
