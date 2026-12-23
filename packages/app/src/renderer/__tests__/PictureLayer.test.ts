// @vitest-environment jsdom
import {
	createPictureImage,
	Map as Map_,
	type PictureImage,
} from "@rail-op-sim/shared";
import { Container, Graphics, Sprite, Text } from "pixi.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pngImage } from "#/lib/__tests__/pictures.fixture";
import { defined } from "#/lib/__tests__/test-helpers";
import { type DecodedPicture, decodePicture } from "#/renderer/decodePicture";
import { createPictureLayer } from "#/renderer/layers/PictureLayer";

const bitmapOf = (width: number, height: number) => ({
	width,
	height,
	close: vi.fn(),
});
const settle = () => new Promise((resolve) => setTimeout(resolve));

/** A layer whose pictures finish decoding when the test says so. */
function heldLayer() {
	const waiting = new Map<
		string,
		{ done: (decoded: DecodedPicture) => void; fail: (err: Error) => void }
	>();
	const decode = vi.fn(
		({ name }: PictureImage) =>
			new Promise<DecodedPicture>((done, fail) => {
				waiting.set(name, { done, fail });
			}),
	);
	const layer = createPictureLayer(decode);
	return {
		layer,
		decode,
		async done(name: string, width = 32, height = 16) {
			const bitmap = bitmapOf(width, height);
			defined(waiting.get(name)).done({ bitmap, width, height });
			await settle();
			return bitmap;
		},
		async fail(name: string) {
			defined(waiting.get(name)).fail(new Error("not an image"));
			await settle();
		},
		drawn: () => layer.container.children.map(({ label }) => label),
	};
}

const station = pngImage("station");
const bridge = pngImage("bridge", 1);

beforeEach(() => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(Text.prototype, "width", "get").mockReturnValue(100);
	vi.spyOn(Text.prototype, "height", "get").mockReturnValue(20);
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("PictureLayer", () => {
	it("draws a pixel as 1/16 of a cell, from the top left corner", async () => {
		const { layer, done } = heldLayer();
		const map = new Map_();
		map.addPicture(station, 2.5, 3);
		layer.sync(map);
		await done("station", 32, 16);
		const [sprite] = layer.container.children;
		expect(sprite).toBeInstanceOf(Sprite);
		// 32 × 16 pixels is 2 × 1 cells, of 32 world pixels each.
		expect(sprite).toMatchObject({ x: 80, y: -96, width: 64, height: 32 });
	});

	it("decodes an image once, and keeps the order of the map", async () => {
		const { layer, decode, done, drawn } = heldLayer();
		const map = new Map_();
		map.addPicture(station, 0, 0);
		map.addPicture(bridge, 0, 0);
		map.addPicture(station, 5, 5);
		layer.sync(map);
		await done("bridge");
		expect(drawn()).toEqual(["picture-bridge"]);
		await done("station");
		layer.sync(map);
		expect(drawn()).toEqual([
			"picture-station",
			"picture-bridge",
			"picture-station",
		]);
		expect(decode).toHaveBeenCalledTimes(2);
	});

	it("draws an empty box with the name of one that cannot be decoded", async () => {
		const { layer, fail, done } = heldLayer();
		const map = new Map_();
		map.addPicture(station, 1, 0);
		map.addPicture(bridge, 0, 0);
		layer.sync(map);
		await fail("station");
		await done("bridge");
		const [box, sprite] = layer.container.children;
		expect(sprite).toBeInstanceOf(Sprite);
		expect(defined(box).x).toBe(32);
		const [outline, name] = defined(box).children;
		expect(outline).toBeInstanceOf(Graphics);
		expect(name).toMatchObject({ text: "station" });
	});

	it("frees one removed after it was drawn", async () => {
		const { layer, done, drawn } = heldLayer();
		const map = new Map_();
		const picture = map.addPicture(station, 0, 0);
		layer.sync(map);
		const bitmap = await done("station");
		map.deletePicture(picture);
		layer.sync(map);
		expect(drawn()).toEqual([]);
		expect(bitmap.close).toHaveBeenCalledOnce();
	});

	it("frees one that no texture can be made of", async () => {
		const close = vi.fn();
		const bitmap = Object.defineProperty(bitmapOf(1, 1), "width", {
			get() {
				throw new Error("lost");
			},
		});
		const layer = createPictureLayer(async () => ({
			bitmap: Object.assign(bitmap, { close }),
			width: 1,
			height: 1,
		}));
		const map = new Map_();
		map.addPicture(station, 0, 0);
		layer.sync(map);
		await settle();
		expect(close).toHaveBeenCalledOnce();
	});

	it("drops one removed while it was decoding", async () => {
		const { layer, done, drawn } = heldLayer();
		const map = new Map_();
		const picture = map.addPicture(station, 0, 0);
		layer.sync(map);
		map.deletePicture(picture);
		layer.sync(map);
		const bitmap = await done("station");
		expect(drawn()).toEqual([]);
		expect(bitmap.close).toHaveBeenCalledOnce();
	});

	it("finds the top one under a point, by its right and bottom edges too", async () => {
		const { layer, done } = heldLayer();
		const map = new Map_();
		const under = map.addPicture(station, 0, 0);
		const over = map.addPicture(bridge, 1, 0);
		layer.sync(map);
		expect(layer.hitTest(1, 1)).toBeNull();
		await done("station", 32, 16);
		await done("bridge", 32, 16);
		expect(layer.hitTest(0, 0)).toBe(under);
		expect(layer.hitTest(40, 31)).toBe(over);
		expect(layer.hitTest(95, 10)).toBe(over);
		expect(layer.hitTest(96, 10)).toBeNull();
		expect(layer.hitTest(40, 32)).toBeNull();
	});

	it("moves a drawing until the next sync, an empty box included", async () => {
		const { layer, fail } = heldLayer();
		const map = new Map_();
		const picture = map.addPicture(station, 1, 0);
		layer.sync(map);
		await fail("station");
		expect(layer.hitTest(40, 10)).toBe(picture);
		layer.moveTo(picture, 200, 50);
		expect(layer.hitTest(40, 10)).toBeNull();
		expect(layer.hitTest(210, 60)).toBe(picture);
		layer.sync(map);
		expect(layer.hitTest(40, 10)).toBe(picture);
	});

	it("leaves a picture where a drag has it when another finishes decoding", async () => {
		const { layer, done } = heldLayer();
		const map = new Map_();
		const picture = map.addPicture(station, 1, 0);
		map.addPicture(bridge, 20, 0);
		layer.sync(map);
		await done("station");
		layer.moveTo(picture, 200, 50);
		await done("bridge");
		expect(layer.hitTest(210, 60)).toBe(picture);
	});

	it("shows a ghost of an image on no map, and frees it when it is put down", async () => {
		const { layer, decode, done, drawn } = heldLayer();
		layer.setGhost(station);
		const bitmap = await done("station");
		const ghost = defined(layer.container.children[0]);
		expect(ghost.visible).toBe(false);
		layer.moveGhost({ x: 48, y: 16 });
		expect(ghost).toMatchObject({ x: 48, y: 16, visible: true, alpha: 0.5 });
		expect(layer.hitTest(50, 20)).toBeNull();

		const map = new Map_();
		map.addPicture(station, 0, 0);
		layer.sync(map);
		expect(drawn()).toEqual(["picture-station", "picture-ghost"]);
		expect(layer.container.children[1]).toMatchObject({ x: 48, visible: true });
		expect(decode).toHaveBeenCalledOnce();

		layer.sync(new Map_());
		expect(bitmap.close).not.toHaveBeenCalled();
		layer.setGhost(null);
		expect(drawn()).toEqual([]);
		expect(bitmap.close).toHaveBeenCalledOnce();
	});

	it.each(["done", "fail"] as const)(
		"says nothing when a picture is %s after the scene is gone",
		async (end) => {
			const held = heldLayer();
			const world = new Container();
			world.addChild(held.layer.container);
			const map = new Map_();
			map.addPicture(station, 0, 0);
			held.layer.sync(map);
			held.layer.destroy();
			await held[end]("station");
			expect(world.children).toEqual([]);
		},
	);
});

describe("decodePicture", () => {
	const decoder = (width: number, height: number) => {
		const bitmap = bitmapOf(width, height);
		const create = vi.fn(async (_: unknown, options?: object) =>
			options ? bitmapOf(8192, 1) : bitmap,
		);
		vi.stubGlobal("createImageBitmap", create);
		return { bitmap, create };
	};

	it("hands the browser the bytes as the type they are", async () => {
		const { bitmap, create } = decoder(20, 10);
		expect(await decodePicture(station)).toEqual({
			bitmap,
			width: 20,
			height: 10,
		});
		expect(create.mock.calls[0]?.[0]).toMatchObject({
			type: "image/png",
			size: 32,
		});
	});

	it("does not unpack one with more pixels than memory has room for", async () => {
		const { create } = decoder(1, 1);
		const bytes = new Uint8Array(32);
		bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
		const header = new DataView(bytes.buffer);
		header.setUint32(12, 0x49484452);
		header.setUint32(16, 30_000);
		header.setUint32(20, 30_000);
		await expect(
			decodePicture(createPictureImage("bomb", bytes)),
		).rejects.toThrow(/more pixels/);
		expect(create).not.toHaveBeenCalled();
	});

	it("shrinks one no graphics card would take, and keeps its size", async () => {
		const { bitmap, create } = decoder(16384, 100);
		expect(await decodePicture(station)).toMatchObject({
			bitmap: { width: 8192 },
			width: 16384,
			height: 100,
		});
		expect(create).toHaveBeenLastCalledWith(bitmap, {
			resizeWidth: 8192,
			resizeHeight: 50,
		});
		expect(bitmap.close).toHaveBeenCalledOnce();
	});
});
