import {
	createTrackData,
	Map as Map_,
	StraightType,
} from "@rail-op-sim/shared";
import { Texture } from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import { createTrackColorLayer } from "#/renderer/layers/TrackColorLayer";
import { createTrackLayer } from "#/renderer/layers/TrackLayer";

function mapWithCustomTrack(): Map_ {
	const map = new Map_();
	map.setImageSize(1);
	const track = map.addTrack(
		createTrackData("straight", StraightType.STRAIGHTH),
		0,
		0,
	);
	track.setTrackMainSpeed(120);
	track.setTrackMainLength(50);
	return map;
}

describe("TrackColorLayer", () => {
	it("does not enable colour tints when sync() is called while hidden", () => {
		const syncColors = vi.fn<(map: Map_, active: boolean) => void>();
		const colorLayer = createTrackColorLayer({ syncColors });
		const map = new Map_();

		colorLayer.sync(map);
		expect(syncColors).not.toHaveBeenCalled();

		colorLayer.hide();
		colorLayer.sync(map);
		expect(syncColors).toHaveBeenCalledTimes(1);
		expect(syncColors).toHaveBeenLastCalledWith(map, false);
	});

	it("applies tints only between show() and hide()", () => {
		const syncColors = vi.fn<(map: Map_, active: boolean) => void>();
		const colorLayer = createTrackColorLayer({ syncColors });
		const map = new Map_();

		colorLayer.show(map);
		expect(syncColors).toHaveBeenLastCalledWith(map, true);

		colorLayer.sync(map);
		expect(syncColors).toHaveBeenCalledTimes(2);
		expect(syncColors).toHaveBeenLastCalledWith(map, true);

		colorLayer.hide();
		expect(syncColors).toHaveBeenLastCalledWith(map, false);

		colorLayer.sync(map);
		expect(syncColors).toHaveBeenCalledTimes(3);
	});

	it("keeps restored tracks themed until the section tool shows colours", () => {
		const themed = Texture.WHITE;
		const colored = Texture.EMPTY;
		const textures = {
			get: vi.fn((): Texture | null => themed),
			getColored: vi.fn((): Texture | null => colored),
			getFile: vi.fn((): Texture | null => null),
		};

		const trackLayer = createTrackLayer(textures);
		const colorLayer = createTrackColorLayer(trackLayer);
		const map = mapWithCustomTrack();

		// 1. Autosave restores the railway.
		colorLayer.hide();
		trackLayer.sync(map);
		colorLayer.sync(map);

		expect(textures.getColored).not.toHaveBeenCalled();

		// 2. Entering the section tool explicitly shows the blue speed+length tint.
		colorLayer.show(map);
		expect(textures.getColored).toHaveBeenCalledWith(
			StraightType.STRAIGHTH,
			"#3b82f6",
			undefined,
		);

		// 3. Leaving the section tool hides the tint; later syncs stay themed.
		colorLayer.hide();
		vi.mocked(textures.getColored).mockClear();
		trackLayer.sync(map);
		colorLayer.sync(map);
		expect(textures.getColored).not.toHaveBeenCalled();

		colorLayer.destroy();
		trackLayer.destroy();
	});

	it("gives way while covered, and comes back only if still shown", () => {
		const syncColors = vi.fn<(map: Map_, active: boolean) => void>();
		const colorLayer = createTrackColorLayer({ syncColors });
		const map = new Map_();

		colorLayer.show(map);
		colorLayer.setCovered(true);
		expect(syncColors).toHaveBeenLastCalledWith(map, false);

		syncColors.mockClear();
		colorLayer.show(map);
		colorLayer.sync(map);
		expect(syncColors).not.toHaveBeenCalled();

		colorLayer.setCovered(false);
		expect(syncColors).toHaveBeenLastCalledWith(map, true);

		colorLayer.setCovered(true);
		colorLayer.hide();
		syncColors.mockClear();
		colorLayer.setCovered(false);
		expect(syncColors).not.toHaveBeenCalled();
	});
});
