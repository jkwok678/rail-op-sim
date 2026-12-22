// @vitest-environment jsdom

import {
	Container,
	EventEmitter,
	Graphics,
	Sprite,
	Texture,
	Ticker,
	UPDATE_PRIORITY,
	updateRenderGroupTransforms,
	ViewContainer,
} from "pixi.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { drawOnChange } from "#/editor/drawOnChange";
import { defined } from "../../lib/__tests__/test-helpers";

type RenderGroup = NonNullable<Container["renderGroup"]>;

/** Resets the change records as a full rebuild in Pixi's RenderGroupSystem does, without a GPU. */
function settle(group: RenderGroup): void {
	// Set while the transforms update, so nothing is uploaded to a render pipe.
	group.structureDidChange = true;
	updateRenderGroupTransforms(group);
	for (const item of group.getChildren()) {
		// Pixi skips hidden items, so theirs stays set until they are shown.
		if (item instanceof ViewContainer && item.globalDisplayStatus === 7) {
			item.didViewUpdate = false;
		}
	}
	group.childrenRenderablesToUpdate.index = 0;
	group.structureDidChange = false;
	group.renderGroupChildren.forEach(settle);
}

function mountApp() {
	const stage = new Container();
	const app = {
		stage,
		ticker: new Ticker(),
		canvas: new EventTarget(),
		renderer: new EventEmitter<"resize">(),
		render: vi.fn(() => {
			stage.enableRenderGroup();
			settle(defined(stage.renderGroup, "stage.renderGroup"));
		}),
	};
	app.ticker.add(app.render, app, UPDATE_PRIORITY.LOW);
	drawOnChange(app);
	return app;
}

describe("drawOnChange", () => {
	let app: ReturnType<typeof mountApp>;
	let world: Container;
	let tile: Sprite;
	let shape: Graphics;
	let time: number;

	function tick(): void {
		time += 16;
		app.ticker.update(time);
	}

	function drawsAfter(change: () => void): number {
		app.render.mockClear();
		change();
		for (let i = 0; i < 3; i++) tick();
		return app.render.mock.calls.length;
	}

	beforeEach(() => {
		app = mountApp();
		time = performance.now();
		world = new Container();
		tile = new Sprite(Texture.WHITE);
		shape = new Graphics().rect(0, 0, 10, 10).fill("red");
		world.addChild(tile, shape);
		app.stage.addChild(world);
		tick();
	});

	it("draws the first frame, even of an empty stage", () => {
		const empty = mountApp();
		empty.ticker.update(performance.now() + 16);
		expect(empty.render).toHaveBeenCalledOnce();
	});

	it("draws nothing while nothing changes", () => {
		expect(drawsAfter(() => {})).toBe(0);
	});

	const changes: [string, () => void][] = [
		["the world pans", () => world.position.set(5, 5)],
		["the world zooms", () => world.scale.set(2)],
		["something moves", () => (tile.x = 5)],
		["something is hidden", () => (tile.visible = false)],
		["something fades", () => (tile.alpha = 0.5)],
		["something is tinted", () => (tile.tint = 0xff0000)],
		["a sprite changes texture", () => (tile.texture = Texture.EMPTY)],
		["a shape is redrawn", () => shape.clear().circle(0, 0, 5).fill("blue")],
		["something is added", () => world.addChild(new Sprite(Texture.WHITE))],
		["something is removed", () => world.removeChild(tile)],
		["something is destroyed", () => tile.destroy()],
		["the draw order changes", () => world.setChildIndex(tile, 1)],
		["the canvas is resized", () => app.renderer.emit("resize")],
		[
			"the graphics context is restored",
			() => app.canvas.dispatchEvent(new Event("webglcontextrestored")),
		],
	];

	it.each(changes)("draws once when %s", (_name, change) => {
		expect(drawsAfter(change)).toBe(1);
	});

	it("draws nothing when a property is set to the value it has", () => {
		expect(
			drawsAfter(() => {
				world.position.set(0, 0);
				world.scale.set(1);
				tile.x = 0;
				tile.visible = true;
				tile.alpha = 1;
				tile.tint = 0xffffff;
				tile.texture = Texture.WHITE;
			}),
		).toBe(0);
	});

	it("draws when something changed while hidden is shown", () => {
		tile.visible = false;
		tile.texture = Texture.EMPTY;
		tick();
		tile.texture = Texture.WHITE;
		tick();
		expect(drawsAfter(() => (tile.visible = true))).toBe(1);
	});

	it("draws when something changes inside a nested render group", () => {
		const nested = new Container({ isRenderGroup: true });
		const inner = new Sprite(Texture.WHITE);
		nested.addChild(inner);
		expect(drawsAfter(() => world.addChild(nested))).toBe(1);
		expect(drawsAfter(() => {})).toBe(0);
		expect(drawsAfter(() => (inner.x = 5))).toBe(1);
	});

	it("draws a move made in the same tick", () => {
		app.render.mockClear();
		app.ticker.addOnce(() => (world.x = 50));
		tick();
		expect(app.render).toHaveBeenCalledOnce();
	});
});
