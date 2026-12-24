// @vitest-environment jsdom
import {
	createTrackData,
	Map as RailMap,
	type SimView,
	StraightType,
	Text,
} from "@rail-op-sim/shared";
import {
	type Container,
	type GenerateTextureOptions,
	Text as PixiText,
	RenderTexture,
	Texture,
} from "pixi.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { gridToWorld } from "#/lib/grid";
import {
	createPictureLayer,
	type PictureLayer,
} from "#/renderer/layers/PictureLayer";
import {
	decodeMapPictures,
	drawMapImage,
	type ImageRenderer,
	type MapImageContent,
	type MapImageOptions,
} from "#/renderer/mapImage";
import { pngOfSize } from "../../lib/__tests__/pictures.fixture";
import { defined, simView, trainView } from "../../lib/__tests__/test-helpers";

const colors = vi.hoisted((): string[] => []);
const svgs = vi.hoisted((): string[] => []);
vi.mock("#/lib/svgToCanvas", () => ({
	svgToCanvas: (svg: string) => {
		svgs.push(svg);
		colors.push(...(svg.match(/fill="[^"]+"/g) ?? []));
		return document.createElement("canvas");
	},
}));

const seg = (gx: number) => ({ gx, gy: 0, entry: 3, exit: 5, from: 0, to: 1 });

const view: SimView = simView({
	routes: [{ id: "R1", kind: "auto", segs: [seg(0), seg(1)] }],
	pendingRoute: { kind: "preferred", segs: [seg(2)] },
	trains: [trainView({ headcode: "1A01", segs: [seg(1), seg(2)] })],
});

/** Track on row 0, in every column from `from` to `to`. */
function line(from = 0, to = 3): RailMap {
	const map = new RailMap();
	for (let gx = from; gx <= to; gx++) {
		map.addTrack(createTrackData("straight", StraightType.STRAIGHTH), gx, 0);
	}
	map.makeTrackList();
	return map;
}

const labelled = (container: Container, label: string): Container =>
	defined(container.getChildByLabel(label, true), label);

interface Drawn {
	frames: { x: number; y: number; width: number; height: number }[];
	layers: string[];
	options: GenerateTextureOptions[];
	stages: Container[];
	tiles: Texture[];
}

function fakeRenderer(onDraw: (stage: Container) => void = () => {}) {
	const drawn: Drawn = {
		frames: [],
		layers: [],
		options: [],
		stages: [],
		tiles: [],
	};
	const renderer: ImageRenderer = {
		textureGenerator: {
			generateTexture(options) {
				const { x, y, width, height } = defined(options.frame, "frame");
				drawn.frames.push({ x, y, width, height });
				drawn.options.push(options);
				drawn.stages.push(options.target);
				const world = defined(options.target.children[0], "world");
				drawn.layers = world.children.map(({ label }) => label);
				const tile = RenderTexture.create({ width: 1, height: 1 });
				drawn.tiles.push(tile);
				onDraw(options.target);
				return tile;
			},
		},
		extract: { pixels: () => ({ pixels: [] }) },
	};
	return { renderer, drawn };
}

const RAILWAY = [
	"picture-layer",
	"element-underlay",
	"track-layer",
	"element-layer",
	"text-layer",
];

const draw = (
	renderer: ImageRenderer,
	map: RailMap,
	content: MapImageContent,
	options: Partial<MapImageOptions> = {},
) =>
	drawMapImage(renderer, map, content, {
		pictures: createPictureLayer(),
		signalsOnRight: false,
		...options,
	});

describe("drawMapImage", () => {
	const putImageData = vi.fn();

	beforeEach(() => {
		// jsdom has neither a 2D context nor its class, and Pixi measures text with both.
		vi.stubGlobal("CanvasRenderingContext2D", class {});
		colors.length = 0;
		svgs.length = 0;
		vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() =>
			Object.assign(Object.create(null), {
				createImageData: (width: number, height: number) => ({
					data: new Uint8ClampedArray(4),
					width,
					height,
				}),
				putImageData,
				measureText: (text: string) => ({
					width: text.length * 10,
					actualBoundingBoxLeft: 0,
					actualBoundingBoxRight: text.length * 10,
					actualBoundingBoxAscent: 8,
					actualBoundingBoxDescent: 2,
				}),
			}),
		);
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
		putImageData.mockReset();
		document.documentElement.classList.remove("dark");
	});

	it.each<[string, MapImageContent, string[]]>([
		["plain", { kind: "plain" }, RAILWAY],
		["grid", { kind: "grid" }, ["ground-layer", ...RAILWAY]],
		["directions", { kind: "directions" }, [...RAILWAY, "direction-layer"]],
		[
			"operating",
			{ kind: "operating", view, longServiceRefs: false },
			[...RAILWAY, "routes", "failures", "trains"],
		],
	])("includes the right layers when %s", (_name, content, layers) => {
		const { renderer, drawn } = fakeRenderer((stage) => {
			const world = defined(stage.children[0], "world");
			expect(world.children.every(({ visible }) => visible)).toBe(true);
		});
		draw(renderer, line(), content);
		expect(drawn.layers).toEqual(layers);
	});

	it("waits for the pictures, makes room for them and leaves them to the caller", async () => {
		const map = line();
		map.addPicture(pngOfSize("plan.png", 160, 16), 3.5, 0.5);
		const bitmap = Object.assign(Object.create(null), { close: vi.fn() });
		const pictures = createPictureLayer(async () => ({
			bitmap,
			width: 160,
			height: 16,
		}));
		pictures.sync(map);
		expect(pictures.container.children).toHaveLength(0);
		await pictures.settled();
		const { renderer, drawn } = fakeRenderer((stage) => {
			expect(labelled(stage, "picture-plan.png").position.x).toBe(112);
		});
		draw(renderer, map, { kind: "plain" }, { pictures });
		// Four cells of track and then ten of picture.
		expect(drawn.frames[0]).toMatchObject({ width: 14 * 32, height: 32 });
		expect(pictures.container.destroyed).toBe(false);
		pictures.destroy();
		expect(bitmap.close).toHaveBeenCalledOnce();
	});

	it("writes the long service references when they are shown", () => {
		const refsDrawn = (longServiceRefs: boolean) => {
			const texts: string[] = [];
			const { renderer } = fakeRenderer((stage) => {
				const [, , longRefs] = labelled(stage, "trains").children;
				for (const text of defined(longRefs).children) {
					if (text instanceof PixiText) texts.push(text.text);
				}
			});
			const [train] = view.trains;
			const trains = [{ ...defined(train), longServiceRef: "5-1A01" }];
			draw(renderer, line(), {
				kind: "operating",
				view: { ...view, trains },
				longServiceRefs,
			});
			return texts;
		};
		expect(refsDrawn(true)).toEqual(["5-1A01"]);
		expect(refsDrawn(false)).toEqual([]);
	});

	describe("decodeMapPictures", () => {
		const placed = (pictures: PictureLayer) =>
			pictures.container.children.map(({ label, x }) => [label, x]);

		it("draws the map as it is after the wait, not as it was before", async () => {
			const map = line();
			const old = map.addPicture(pngOfSize("old", 16, 16), 0, 0);
			const kept = map.addPicture(pngOfSize("kept", 32, 16), 0, 0);
			const decoded: string[] = [];
			vi.stubGlobal("createImageBitmap", async () => {
				decoded.push("one");
				if (decoded.length === 2) {
					map.deletePicture(old);
					map.addPicture(pngOfSize("new", 48, 16), 5, 0);
					kept.moveTo(3, 0);
				}
				return { width: 16, height: 16, close: () => {} };
			});
			const pictures = await decodeMapPictures(map);
			expect(decoded).toHaveLength(3);
			expect(placed(pictures)).toEqual([
				["picture-kept", 3 * 32],
				["picture-new", 5 * 32],
			]);
			pictures.destroy();
		});

		it("draws the box of a damaged picture in the light theme", async () => {
			vi.spyOn(console, "warn").mockImplementation(() => {});
			vi.stubGlobal("createImageBitmap", async () => {
				throw new Error("damaged");
			});
			const map = line();
			map.addPicture(pngOfSize("bad", 16, 16), 0, 0);
			const pictures = await decodeMapPictures(map);
			const name = labelled(pictures.container, "picture-bad").children.find(
				(child) => child instanceof PixiText,
			);
			expect(name?.style.fill).toBe("#737373");
			pictures.destroy();
		});
	});

	it("draws signals on the side the map shows them", () => {
		const map = line();
		map.addTrack(createTrackData("signal", "SIGNALLEFT"), 9, 0);
		const { renderer } = fakeRenderer();
		draw(renderer, map, { kind: "plain" });
		const left = [...svgs];
		svgs.length = 0;
		draw(renderer, map, { kind: "plain" }, { signalsOnRight: true });
		expect(svgs).toHaveLength(left.length);
		expect(svgs.filter((svg, i) => svg !== left[i])).toHaveLength(1);
	});

	it("leaves out a route that is still being set", () => {
		const { renderer } = fakeRenderer((stage) => {
			const width = (label: string) =>
				labelled(stage, label).getLocalBounds().width;
			expect(width("set routes")).toBeGreaterThan(0);
			expect(width("pending route")).toBe(0);
		});
		draw(renderer, line(), { kind: "operating", view, longServiceRefs: false });
	});

	it("draws in tiles at half scale and joins them in place", () => {
		const { renderer, drawn } = fakeRenderer();
		const canvas = draw(renderer, line(0, 599), { kind: "plain" });
		expect([canvas.width, canvas.height]).toEqual([9600, 16]);
		expect(drawn.options[0]).toMatchObject({
			resolution: 0.5,
			clearColor: "#ffffff",
		});
		expect(drawn.frames[1]).toEqual({ x: 4096, y: 0, width: 4096, height: 32 });
		expect(putImageData.mock.calls.map(([, x, y]) => [x, y])).toEqual([
			[0, 0],
			[2048, 0],
			[4096, 0],
			[6144, 0],
			[8192, 0],
		]);
	});

	it("puts the railway's top left corner at the image's, wherever it lies", () => {
		const { renderer } = fakeRenderer((stage) => {
			const { x, y } = gridToWorld(100, 0);
			const { position } = defined(stage.children[0], "world");
			expect([position.x + x, position.y + y]).toEqual([16, 16]);
		});
		const canvas = draw(renderer, line(100, 103), {
			kind: "plain",
		});
		expect([canvas.width, canvas.height]).toEqual([128, 32]);
	});

	it("uses the light theme while the page is dark", () => {
		document.documentElement.classList.add("dark");
		const map = line();
		map.addText(
			new Text(0, 0, "Depot", { family: "sans-serif", pointSize: 12 }),
		);
		const { renderer } = fakeRenderer((stage) => {
			const label = labelled(stage, "text-0");
			if (!(label instanceof PixiText)) throw new Error("expected a Text");
			expect(label.style.fill).toBe("#0a0a0a");
		});
		draw(renderer, map, { kind: "plain" });
		expect(colors).toContain('fill="#0a0a0a"');
	});

	it("destroys everything it made", () => {
		const { renderer, drawn } = fakeRenderer();
		draw(renderer, line(), { kind: "operating", view, longServiceRefs: false });
		expect(drawn.stages.every(({ destroyed }) => destroyed)).toBe(true);
		expect(drawn.tiles.every(({ destroyed }) => destroyed)).toBe(true);
	});

	it("destroys everything it made when a tile cannot be read", () => {
		const { renderer, drawn } = fakeRenderer();
		const bakes: Texture[] = [];
		const from = Texture.from;
		vi.spyOn(Texture, "from").mockImplementation((...args) => {
			const texture = from(...args);
			bakes.push(texture);
			return texture;
		});
		renderer.extract.pixels = () => {
			throw new Error("context lost");
		};
		expect(() => draw(renderer, line(), { kind: "grid" })).toThrow(
			"context lost",
		);
		expect(bakes.length).toBeGreaterThan(0);
		for (const made of [...bakes, ...drawn.tiles, ...drawn.stages]) {
			expect(made.destroyed).toBe(true);
		}
	});

	it("draws nothing for an empty map or one that is too big", () => {
		const { renderer, drawn } = fakeRenderer();
		expect(() => draw(renderer, new RailMap(), { kind: "plain" })).toThrow(
			"The map is empty.",
		);
		const wide = line(0, 1024);
		expect(() => draw(renderer, wide, { kind: "plain" })).toThrow("too big");
		expect(drawn.tiles).toEqual([]);
	});

	it("makes room for a label that sticks out past the track", () => {
		const map = line();
		map.addText(
			new Text(3, 0, "Depot", { family: "sans-serif", pointSize: 12 }),
		);
		const { renderer } = fakeRenderer();
		const canvas = draw(renderer, map, { kind: "plain" });
		// The label starts at the last cell's centre and is 50 wide, so it needs two cells more.
		expect(canvas.width).toBe(6 * 32);
	});
});
