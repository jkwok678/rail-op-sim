// @vitest-environment jsdom
import { SignalAspect } from "@rail-op-sim/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

// jsdom has no 2D context, so the drawing is stubbed and the markup it would
// have drawn is recorded instead.
const drawn = vi.hoisted((): string[] => []);
const canvases = vi.hoisted((): { shared: HTMLCanvasElement | null } => ({
	shared: null,
}));
vi.mock("#/lib/svgToCanvas", () => ({
	svgToCanvas: (svg: string) => {
		drawn.push(svg);
		return canvases.shared ?? document.createElement("canvas");
	},
}));

const { createTextureCache } = await import("#/renderer/textureCache");

describe("texture cache", () => {
	beforeEach(() => {
		drawn.length = 0;
		canvases.shared = null;
	});

	it("has the art ready as soon as it is created", () => {
		expect(createTextureCache("light", {}).get("STRAIGHTH")).not.toBeNull();
	});

	it("bakes each file once, however it is asked for", () => {
		const cache = createTextureCache("light", {});
		const texture = cache.get("STRAIGHTH");
		expect(cache.get("STRAIGHTH")).toBe(texture);
		expect(cache.getFile("straightH.svg")).toBe(texture);
		expect(drawn).toHaveLength(1);
	});

	it("gives a shunt signal its own art", () => {
		const cache = createTextureCache("light", {});
		expect(cache.get("SIGNALLEFT", SignalAspect.SHUNT)).toBe(
			cache.getFile("shuntLeftRed.svg"),
		);
		expect(cache.get("SIGNALLEFT")).toBe(cache.getFile("signalLeft.svg"));
	});

	it("keeps coloured bakes apart from themed ones", () => {
		const cache = createTextureCache("light", {});
		const colored = cache.getColored("STRAIGHTH", "#3b82f6");
		expect(colored).not.toBe(cache.get("STRAIGHTH"));
		expect(cache.getColored("STRAIGHTH", "#3b82f6")).toBe(colored);
		expect(drawn[0]).toContain("#3b82f6");
	});

	it("bakes again after a theme change", () => {
		const cache = createTextureCache("light", {});
		cache.get("STRAIGHTH");
		cache.setTheme("dark", {});
		cache.get("STRAIGHTH");
		expect(drawn).toHaveLength(2);
	});

	it("leaves another cache's textures alone when it is destroyed", () => {
		canvases.shared = document.createElement("canvas");
		const live = createTextureCache("light", {}).get("STRAIGHTH");
		const image = createTextureCache("light", {});
		expect(image.get("STRAIGHTH")).not.toBe(live);
		image.destroy();
		expect(live?.destroyed).toBe(false);
	});

	it("flips every signal bake when signals move to the right, and nothing else", () => {
		const cache = createTextureCache("light", {});
		const straight = cache.get("STRAIGHTH");
		const left = cache.get("SIGNALLEFT");
		cache.setSignalsOnRight(true);
		expect(cache.get("STRAIGHTH")).toBe(straight);
		expect(cache.get("SIGNALLEFT")).not.toBe(left);
		cache.getFile("signalLeftGreen.svg");
		cache.get("SIGNALLEFT", SignalAspect.SHUNT);
		cache.getColored("SIGNALLEFT", "#3b82f6");
		// The level track stays on rows 7 and 8, so only a flipped signal is above it.
		for (const svg of drawn.slice(-3)) expect(svg).toMatch(/ y="0"/);
		cache.setSignalsOnRight(false);
		expect(cache.get("SIGNALLEFT")).toBe(left);
	});

	it("starts on the side it is given", () => {
		createTextureCache("light", {}, true).get("SIGNALLEFT");
		expect(drawn[0]).toMatch(/ y="0"/);
	});

	it("is null for art that does not exist", () => {
		const cache = createTextureCache("light", {});
		expect(cache.get("NOPE")).toBeNull();
		expect(cache.getColored("NOPE", "#3b82f6")).toBeNull();
		expect(cache.getFile("nope.svg")).toBeNull();
	});
});
