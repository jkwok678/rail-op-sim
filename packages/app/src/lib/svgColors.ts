/**
 * why: the art is authored with a fixed hex palette and only `<rect>` fills,
 * so a string replace is safe and runs in Node tests as well as the browser.
 */

export type ColorMap = Record<string, string>;

export const SOURCE_FILLS = {
	rail: "#000000",
	platform: "#cccccc",
	signalRed: "#ff0000",
	bridgeRed: "#cc0000",
} as const;

/** why: case-insensitive, because authored hex and theme hex do not agree on case. */
export function recolorSvg(svg: string, colorMap: ColorMap): string {
	let out = svg;
	for (const [from, to] of Object.entries(colorMap)) {
		const pattern = new RegExp(`fill="${escapeRegExp(from)}"`, "gi");
		out = out.replace(pattern, `fill="${to}"`);
	}
	return out;
}

function escapeRegExp(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const normalizedCache = new Map<string, string>();

/**
 * why: PixiJS cannot parse CSS variables or non-sRGB colours, so they are
 * resolved here. Returns the input unchanged during SSR, where there is no DOM.
 * Cached so a theme toggle does not build a new probe for a colour already seen.
 */
export function normalizeCssColor(input: string): string {
	if (typeof document === "undefined") return input;

	const cached = normalizedCache.get(input);
	if (cached) return cached;

	const probe = document.createElement("span");
	probe.style.color = input;
	probe.style.display = "none";
	document.body.appendChild(probe);
	const computed = getComputedStyle(probe).color;
	document.body.removeChild(probe);

	// why: legacy rgb() needs no canvas; modern `color(srgb …)` does.
	const fast = rgbToHex(computed);
	if (fast) {
		normalizedCache.set(input, fast);
		return fast;
	}

	const canvas = document.createElement("canvas");
	canvas.width = 1;
	canvas.height = 1;
	const ctx = canvas.getContext("2d");
	if (!ctx) {
		normalizedCache.set(input, input);
		return input;
	}

	ctx.fillStyle = computed;
	ctx.fillRect(0, 0, 1, 1);
	const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
	const hex = (n: number) => n.toString(16).padStart(2, "0");
	const result = `#${hex(r)}${hex(g)}${hex(b)}`;
	normalizedCache.set(input, result);
	return result;
}

function rgbToHex(rgb: string): string | null {
	const match = rgb.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
	if (!match) return null;
	const [, r = "0", g = "0", b = "0"] = match;
	const hex = (n: string) => Number(n).toString(16).padStart(2, "0");
	return `#${hex(r)}${hex(g)}${hex(b)}`;
}

/** why: styles.css's light colours, which cannot be read from the page while it is dark. */
export const LIGHT_THEME = {
	foreground: "#0a0a0a",
	mutedForeground: "#737373",
	grid: "#173a40",
} as const;

export const themeColorMap = (theme: {
	foreground: string;
	mutedForeground: string;
}): ColorMap => ({
	[SOURCE_FILLS.rail]: theme.foreground,
	[SOURCE_FILLS.platform]: theme.mutedForeground,
});

/** why: reds stay literal so signals and bridges stay legible on either theme. */
export function buildThemeColorMap(): ColorMap {
	// why: otherwise a caller reuses the previous theme's hex for the same variable.
	normalizedCache.clear();
	return themeColorMap({
		foreground: normalizeCssColor("var(--foreground)"),
		mutedForeground: normalizeCssColor("var(--muted-foreground)"),
	});
}

/** why: `currentColor` and CSS variables track the theme through the cascade, so no re-bake is needed. */
export function buildDomColorMap(): ColorMap {
	return {
		[SOURCE_FILLS.rail]: "currentColor",
		[SOURCE_FILLS.platform]: "var(--muted-foreground)",
	};
}
