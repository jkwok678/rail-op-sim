import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { LIGHT_THEME } from "#/lib/svgColors";
import { defined } from "./test-helpers";

const css = readFileSync(
	fileURLToPath(new URL("../../styles.css", import.meta.url)),
	"utf8",
);
const light = css.slice(css.indexOf(":root {"), css.indexOf(".dark {"));

const token = (name: string): string =>
	defined(light.match(new RegExp(`--${name}: ([^;]+);`))?.[1], name);

/** A grey's oklch lightness is the cube root of its linear light. */
function greyHex(oklch: string): string {
	const lightness = Number(defined(oklch.match(/^oklch\((\S+) 0 0\)$/)?.[1]));
	const linear = lightness ** 3;
	const srgb =
		linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
	const hex = Math.round(srgb * 255)
		.toString(16)
		.padStart(2, "0");
	return `#${hex}${hex}${hex}`;
}

it("matches the light colours in styles.css", () => {
	expect(LIGHT_THEME).toEqual({
		foreground: greyHex(token("foreground")),
		mutedForeground: greyHex(token("muted-foreground")),
		grid: token("sea-ink"),
	});
});
