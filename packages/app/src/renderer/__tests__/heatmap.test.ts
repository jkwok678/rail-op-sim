import { describe, expect, it } from "vitest";
import { heatmapColor, heatmapKey } from "#/renderer/heatmap";

const RED = 0xff0000;
const GREEN = 0x00ff00;
const VIOLET = 0x7f00ff;

describe("heatmapColor", () => {
	it.each([
		["speed", 10, 400],
		["length", 10, 3000],
	] as const)("runs %s from red at %i to violet at %i", (kind, low, high) => {
		expect(heatmapColor(kind, low, false)).toBe(RED);
		expect(heatmapColor(kind, high, false)).toBe(VIOLET);
		expect(heatmapColor(kind, low, true)).toBe(VIOLET);
		expect(heatmapColor(kind, high, true)).toBe(RED);
	});

	it.each([
		["speed", 10, 400],
		["length", 10, 3000],
	] as const)(
		"puts the middle of %s at the geometric mean",
		(kind, low, high) => {
			const middle = heatmapColor(kind, Math.sqrt(low * high), false);
			// why: the mean is not exact in floating point, so it may fall a step to either side of green.
			expect((middle >> 8) & 0xff).toBeGreaterThanOrEqual(0xfe);
			expect((middle >> 16) & 0xff).toBeLessThanOrEqual(1);
			expect(middle & 0xff).toBeLessThanOrEqual(1);
		},
	);

	it("gives values outside the scale the end colour", () => {
		for (const low of [-1, 0, 1]) {
			expect(heatmapColor("speed", low, false)).toBe(RED);
		}
		expect(heatmapColor("speed", 1000, false)).toBe(VIOLET);
		expect(heatmapColor("length", 90_000, false)).toBe(VIOLET);
	});

	it("mixes neighbouring colours in RGB, dropping fractions as RailOS does", () => {
		// ln(100 / 10) / ln(300) × 6 = 2.422, so 42% of the way from yellow to green.
		expect(heatmapColor("length", 100, false)).toBe((147 << 16) | GREEN);
	});
});

describe("heatmapKey", () => {
	it("marks the seven colours with their values", () => {
		expect(heatmapKey("speed", false).map((s) => s.value)).toEqual([
			10, 18, 34, 63, 117, 216, 400,
		]);
		expect(heatmapKey("length", false).map((s) => s.value)).toEqual([
			10, 26, 67, 173, 448, 1159, 3000,
		]);
	});

	it.each([false, true])(
		"matches the colours drawn, swapped: %s",
		(redHigh) => {
			const key = heatmapKey("speed", redHigh);
			for (const { value, color } of key) {
				expect(color).toBe(heatmapColor("speed", value, redHigh));
			}
			expect([key.at(0)?.position, key.at(-1)?.position]).toEqual([0, 1]);
			expect(key.at(0)?.color).toBe(redHigh ? VIOLET : RED);
		},
	);
});
