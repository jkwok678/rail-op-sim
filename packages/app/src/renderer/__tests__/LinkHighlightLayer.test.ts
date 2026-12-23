import { describe, expect, it } from "vitest";
import { createLinkHighlightLayer } from "#/renderer/layers/LinkHighlightLayer";
import type { TextureCache } from "#/renderer/textureCache";

const cache: TextureCache = {
	get: () => null,
	getColored: () => null,
	getFile: () => null,
	setTheme() {},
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
