// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditorStore } from "#/store/editor-store";
import {
	decodeDocument,
	downloadDocument,
	encodeDocument,
} from "../documentFile";

const syntaxError = (message: string) => new Error(`Broken: ${message}`);
const loaded = vi.fn();

/** Stands in for the connection: YAML is fetched again until it arrives. */
function serveYaml(available: boolean) {
	vi.doMock("yaml", async (importActual) => {
		loaded();
		if (!available) throw new Error("Failed to fetch");
		return importActual();
	});
}

beforeEach(() => {
	loaded.mockClear();
	vi.resetModules();
	serveYaml(true);
});

afterEach(() => {
	vi.doUnmock("yaml");
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	useEditorStore.setState({ saveFormat: "json" });
});

describe("loading YAML on demand", () => {
	it("leaves it alone while every document is JSON", async () => {
		const text = await encodeDocument({ a: 1 }, "json");
		expect(await decodeDocument(text, "json", syntaxError)).toEqual({ a: 1 });
		useEditorStore.getState().setSaveFormat("json");
		await vi.dynamicImportSettled();
		expect(loaded).not.toHaveBeenCalled();
	});

	it("fetches it as soon as saves will need it", async () => {
		useEditorStore.getState().setSaveFormat("yaml");
		await vi.waitFor(() => expect(loaded).toHaveBeenCalledOnce());
	});

	it("does not blame the file when YAML could not be loaded, and tries again", async () => {
		serveYaml(false);
		const read = () => decodeDocument("a: 1", "yaml", syntaxError);
		await expect(read()).rejects.toThrow(/could not be loaded/);
		await expect(encodeDocument({ a: 1 }, "yaml")).rejects.toThrow(
			/could not be loaded/,
		);
		serveYaml(true);
		expect(await read()).toEqual({ a: 1 });
	});
});

describe("downloadDocument", () => {
	const download = (format: "json" | "yaml") => {
		const blobs: Blob[] = [];
		vi.stubGlobal(
			"URL",
			Object.assign(URL, {
				createObjectURL: (blob: Blob) => {
					blobs.push(blob);
					return "blob:test";
				},
				revokeObjectURL: () => {},
			}),
		);
		const click = vi
			.spyOn(HTMLAnchorElement.prototype, "click")
			.mockImplementation(() => {});
		return { blobs, click, done: downloadDocument({ a: 1 }, format, "a.txt") };
	};

	it.each([
		["json", '{\n  "a": 1\n}', "application/json"],
		["yaml", "a: 1\n", "application/yaml"],
	] as const)("writes the document as %s", async (format, text, type) => {
		const { blobs, click, done } = download(format);
		await done;
		expect(click).toHaveBeenCalledOnce();
		expect(blobs.map((b) => [b.size, b.type])).toEqual([[text.length, type]]);
	});

	it("starts no download when YAML could not be loaded", async () => {
		serveYaml(false);
		const { click, done } = download("yaml");
		await expect(done).rejects.toThrow(/could not be loaded/);
		expect(click).not.toHaveBeenCalled();
	});
});
