import {
	createTrackData,
	Map as Map_,
	StraightType,
} from "@rail-op-sim/shared";
import { Texture } from "pixi.js";
import { describe, expect, it } from "vitest";
import { defined } from "#/lib/__tests__/test-helpers";
import { createElementLayer } from "#/renderer/layers/ElementLayer";

/** A railway of one cell with a level crossing, and its sprite. */
function crossingLayer() {
	const usual = new Texture();
	const lowered = new Texture();
	const layer = createElementLayer({
		get: () => usual,
		getFile: (file) => (file === "lowered.svg" ? lowered : null),
	});
	const map = new Map_();
	map.setImageSize(1);
	map
		.addTrack(createTrackData("straight", StraightType.STRAIGHTH), 2, 0)
		.addLevelCrossing();
	layer.sync(map);
	const sprite = () => {
		const child = layer.container.children.find(
			(c) => c.label === "element-2,0:lc",
		);
		return defined(child, "crossing sprite");
	};
	return { layer, map, sprite, usual, lowered };
}

describe("the art of a level crossing", () => {
	it("is swapped in, hidden with null, and put back when nothing is asked for", () => {
		const { layer, sprite, usual, lowered } = crossingLayer();
		expect(sprite()).toMatchObject({ visible: true, texture: usual });
		layer.setLevelCrossingArt(new Map([["2,0", "lowered.svg"]]));
		expect(sprite()).toMatchObject({ visible: true, texture: lowered });
		layer.setLevelCrossingArt(new Map([["2,0", null]]));
		expect(sprite().visible).toBe(false);
		layer.setLevelCrossingArt(new Map());
		expect(sprite()).toMatchObject({ visible: true, texture: usual });
	});

	it("survives a rebuild of the railway", () => {
		const { layer, map, sprite, lowered } = crossingLayer();
		layer.setLevelCrossingArt(new Map([["2,0", "lowered.svg"]]));
		layer.sync(new Map_());
		layer.sync(map);
		expect(sprite()).toMatchObject({ visible: true, texture: lowered });
	});
});
