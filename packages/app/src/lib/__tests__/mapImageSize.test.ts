import { describe, expect, it } from "vitest";
import {
	growToCells,
	imageSize,
	imageTiles,
	MAX_IMAGE_SIDE,
	unionRect,
} from "#/lib/mapImageSize";

const cells = (columns: number, rows: number) => ({
	left: -16,
	top: -16,
	right: columns * 32 - 16,
	bottom: rows * 32 - 16,
});

describe("imageSize", () => {
	it("draws Lea Valley's cells at our usual scale", () => {
		expect(imageSize(cells(112, 50))).toEqual({
			pixelsPerCell: 32,
			width: 3584,
			height: 1600,
		});
	});

	it.each([
		["wide", 512, 1],
		["tall", 1, 512],
	])("keeps the usual scale up to the limit when %s", (_name, w, h) => {
		const size = imageSize(cells(w, h));
		expect(size?.pixelsPerCell).toBe(32);
		expect(Math.max(size?.width ?? 0, size?.height ?? 0)).toBe(MAX_IMAGE_SIDE);
	});

	it.each([
		["wide", 513, 1],
		["tall", 1, 513],
	])("halves the scale one cell past the limit when %s", (_name, w, h) => {
		expect(imageSize(cells(w, h))).toEqual({
			pixelsPerCell: 16,
			width: w * 16,
			height: h * 16,
		});
	});

	it("is null only when even the smaller scale is too big", () => {
		expect(imageSize(cells(1024, 1))?.width).toBe(MAX_IMAGE_SIDE);
		expect(imageSize(cells(1025, 1))).toBeNull();
		expect(imageSize(cells(1, 1025))).toBeNull();
	});
});

describe("growToCells", () => {
	it("leaves whole cells alone", () => {
		expect(growToCells(cells(3, 2))).toEqual(cells(3, 2));
	});

	it("grows each side to the next cell edge", () => {
		expect(
			growToCells({ left: -17, top: -49, right: 50.5, bottom: 16.1 }),
		).toEqual({ left: -48, top: -80, right: 80, bottom: 48 });
	});
});

describe("unionRect", () => {
	it("covers both", () => {
		expect(
			unionRect(
				{ left: 0, top: 5, right: 10, bottom: 15 },
				{ left: -3, top: 8, right: 7, bottom: 40 },
			),
		).toEqual({ left: -3, top: 5, right: 10, bottom: 40 });
	});
});

describe("imageTiles", () => {
	it("is one tile for a small image", () => {
		expect(imageTiles({ width: 2048, height: 64 })).toEqual([
			{ x: 0, y: 0, width: 2048, height: 64 },
		]);
	});

	it("cuts the last row and column short", () => {
		expect(imageTiles({ width: 3584, height: 2080 })).toEqual([
			{ x: 0, y: 0, width: 2048, height: 2048 },
			{ x: 2048, y: 0, width: 1536, height: 2048 },
			{ x: 0, y: 2048, width: 2048, height: 32 },
			{ x: 2048, y: 2048, width: 1536, height: 32 },
		]);
	});
});
