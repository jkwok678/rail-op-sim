/** why: Pixi colours are 0xRRGGBB numbers, and CSS needs a hex string. */
export const cssHex = (color: number): string =>
	`#${color.toString(16).padStart(6, "0")}`;
