import { expect, it, vi } from "vitest";

vi.mock("pixi.js", () => {
	throw new Error("the page's own code imported pixi.js");
});
vi.mock("yaml", () => {
	throw new Error("the page's own code imported yaml");
});

// why: loading the whole page takes 5 s, the usual limit, when every test file runs at once.
const LOAD_TIMEOUT_MS = 30_000;

// Biome cannot restrict value imports while allowing type ones, so this loads
// the whole page as the server does and fails if anything reaches either.
it(
	"keeps Pixi and YAML out of the page's own code",
	async () => {
		const { SimLayout } = await import("#/components/sim/SimLayout");
		expect(SimLayout).toBeTypeOf("function");
	},
	LOAD_TIMEOUT_MS,
);
