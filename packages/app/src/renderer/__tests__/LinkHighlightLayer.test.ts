import {
	createTrackData,
	Map as Map_,
	SignalAspect,
	SignalType,
} from "@rail-op-sim/shared";
import { Sprite, Texture } from "pixi.js";
import { describe, expect, it } from "vitest";
import { createLinkHighlightLayer } from "#/renderer/layers/LinkHighlightLayer";
import type { TextureCache } from "#/renderer/textureCache";
import { expectInstance } from "../../lib/__tests__/test-helpers";

const cache: TextureCache = {
	get: () => null,
	getColored: () => null,
	getFile: () => null,
	setTheme() {},
	setSignalsOnRight() {},
	destroy() {},
};

describe("the outline of a selected area", () => {
	it("runs round the outer edges of the area, and goes with it", () => {
		const layer = createLinkHighlightLayer(cache);
		layer.setAreaSelection({ left: -1, bottom: 0, right: 2, top: 1 });

		const { minX, maxX, minY, maxY } = layer.selection.getLocalBounds();
		// why: the bounds include the stroke, which reaches past the edge on both sides.
		const near = (value: number, edge: number) =>
			expect(Math.abs(value - edge)).toBeLessThanOrEqual(3);
		near(minX, -48);
		near(maxX, 80);
		near(minY, -48);
		near(maxY, 16);
		expect(layer.container.visible).toBe(false);

		layer.setAreaSelection(null);
		expect(layer.selection.getLocalBounds().width).toBe(0);
	});
});

describe("the outline of a selected element", () => {
	it("shows on its own, without the wash over linked track", () => {
		const layer = createLinkHighlightLayer(cache);
		expect(layer.selection.getLocalBounds().width).toBe(0);

		layer.setElementSelection({ gx: 2, gy: 1 });
		expect(layer.selection.visible).toBe(true);
		expect(layer.selection.getLocalBounds().width).toBeGreaterThan(0);
		expect(layer.container.visible).toBe(false);

		layer.setElementSelection(null);
		expect(layer.selection.getLocalBounds().width).toBe(0);
	});
});

it("puts the new art on a selected section's tint", () => {
	let tint = new Texture();
	const layer = createLinkHighlightLayer({ ...cache, getColored: () => tint });
	const map = new Map_();
	map.setImageSize(1);
	map.addTrack(
		createTrackData("signal", SignalType.SIGNALLEFT, {
			aspect: SignalAspect.TWO_ASPECT,
		}),
		0,
		0,
	);
	const cell = { gx: 0, gy: 0 };
	layer.highlightSection(map, [cell], cell, cell);
	const shown = () =>
		expectInstance(
			layer.container.getChildByLabel("section-route")?.children[0],
			Sprite,
		).texture;
	expect(shown()).toBe(tint);

	tint = new Texture();
	expect(shown()).not.toBe(tint);
	layer.redrawSectionRoute();
	expect(shown()).toBe(tint);
});
