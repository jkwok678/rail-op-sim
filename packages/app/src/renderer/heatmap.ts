import type { HeatmapKind } from "#/lib/displaySettings";

/** why: RailOS fixes these ends, km/h and metres, so a colour means the same on every railway. */
const RANGES: Record<HeatmapKind, { low: number; high: number }> = {
	speed: { low: 10, high: 400 },
	length: { low: 10, high: 3000 },
};

/** why: RailOS's own colours: red, orange, yellow, green, cyan, blue and violet. */
const COLORS = [
	[255, 0, 0],
	[255, 127, 0],
	[255, 255, 0],
	[0, 255, 0],
	[0, 255, 255],
	[0, 0, 255],
	[127, 0, 255],
] as const;

const LAST = COLORS.length - 1;

function positionOf(kind: HeatmapKind, value: number): number {
	const { low, high } = RANGES[kind];
	const inside = Math.min(high, Math.max(low, value));
	return Math.log(inside / low) / Math.log(high / low);
}

function colorAt(position: number): number {
	const index = Math.floor(position * LAST);
	const [from = COLORS[0], to = from] = COLORS.slice(index, index + 2);
	const t = position * LAST - index;
	// why: RailOS stores each channel in an int, which drops the fraction.
	const mix = (a: number, b: number) => Math.trunc(a + (b - a) * t);
	return (
		(mix(from[0], to[0]) << 16) |
		(mix(from[1], to[1]) << 8) |
		mix(from[2], to[2])
	);
}

/** why: red is the low end unless `redHigh` swaps the ends. */
export function heatmapColor(
	kind: HeatmapKind,
	value: number,
	redHigh: boolean,
): number {
	const position = positionOf(kind, value);
	return colorAt(redHigh ? 1 - position : position);
}

export interface HeatmapStop {
	value: number;
	/** why: 0 at the low end and 1 at the high end. */
	position: number;
	color: number;
}

/** why: one stop for each colour, so a gradient drawn between them is the scale itself. */
export function heatmapKey(kind: HeatmapKind, redHigh: boolean): HeatmapStop[] {
	const { low, high } = RANGES[kind];
	return COLORS.map((_, i) => {
		const value = Math.round(low * (high / low) ** (i / LAST));
		return {
			value,
			position: positionOf(kind, value),
			color: heatmapColor(kind, value, redHigh),
		};
	});
}
