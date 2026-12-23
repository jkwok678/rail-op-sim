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
