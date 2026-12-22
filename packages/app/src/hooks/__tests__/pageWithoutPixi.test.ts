import { expect, it, vi } from "vitest";

vi.mock("pixi.js", () => {
	throw new Error("the page's own code imported pixi.js");
});

// Biome cannot restrict value imports while allowing type ones, so this loads
// the whole page as the server does and fails if anything reaches Pixi.
it("keeps Pixi out of the page's own code", async () => {
	const { SimLayout } = await import("#/components/sim/SimLayout");
	expect(SimLayout).toBeTypeOf("function");
});
