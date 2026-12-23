import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadDocument } from "#/lib/documentFile";
import { showHome } from "#/lib/frameRailway";
import {
	convertRailosFiles,
	downloadRailosImport,
	openRailosImport,
	RailosImportError,
	type RailosSourceFile,
	railosDownloadNames,
} from "#/lib/railosImport";
import { replaceWork } from "#/lib/replaceWork";
import { useImportNoticeStore } from "#/store/import-notice-store";

vi.mock("#/lib/documentFile", () => ({ downloadDocument: vi.fn() }));
vi.mock("#/lib/frameRailway", () => ({ showHome: vi.fn() }));
vi.mock("#/lib/replaceWork", () => ({
	replaceWork: vi.fn(async () => ({ replaced: true, problem: null })),
}));

const source = (name: string): RailosSourceFile => {
	const buffer = readFileSync(
		fileURLToPath(new URL(`../../../../../test-data/${name}`, import.meta.url)),
	);
	return {
		name,
		bytes: new Uint8Array(buffer),
	};
};

const text = (name: string, body: string): RailosSourceFile => ({
	name,
	bytes: new TextEncoder().encode(body),
});

const RLY = "Lea Valley.rly";
const TTB = "Lea Valley Lines 2022.ttb";

describe("convertRailosFiles", () => {
	it("converts a railway and timetable picked together, in either order", () => {
		const result = convertRailosFiles([source(TTB), source(RLY)]);
		expect(result.railway?.data.tracks.length).toBe(1557);
		expect(result.railway?.summary).toBe(
			"1,557 track elements, 267 other elements, 70 labels",
		);
		expect(result.timetable?.data.title).toBe("Lea Valley Lines 2022");
		expect(result.timetable?.summary).toBe("564 services");
		expect(result.warnings).toHaveLength(3);
		expect(result.warnings).toContainEqual(
			expect.stringContaining("20 comments were not imported."),
		);
	});

	it("converts a railway on its own", () => {
		const result = convertRailosFiles([source(RLY)]);
		expect(result.railway).toBeDefined();
		expect(result.timetable).toBeUndefined();
	});

	it("refuses two railways", () => {
		expect(() => convertRailosFiles([source(RLY), source(RLY)])).toThrow(
			RailosImportError,
		);
	});

	it("refuses a file that is not RailOS", () => {
		expect(() => convertRailosFiles([text("railway.json", "{}")])).toThrow(
			/railway\.json is not a RailOS file/,
		);
	});

	it("takes images along with the railway, whatever the case of their extension", () => {
		const { bytes } = source(RLY);
		const { railway, warnings } = convertRailosFiles([
			text("Logo.PNG", "x"),
			{ name: RLY, bytes },
			text("plan.jpg", "x"),
		]);
		expect(railway?.data.tracks.length).toBe(1557);
		expect(warnings).toContainEqual(
			expect.stringContaining("does not use: “Logo.PNG”, “plan.jpg”."),
		);
	});

	it("keeps the pictures in the railway it gives", () => {
		const rly = [
			...["v2.0", "0", "0", "1", "**Active elements**1"],
			...["0", "1", "0", "0", "100", "100", "100", "100", "", "", ""],
			...["0", "**Inactive elements**", "0", "0"],
			...["1", "Logo.bmp", "24", "8"],
		].join("\n");
		const { railway, warnings } = convertRailosFiles([
			text("line.rly", rly),
			text("logo.bmp", "BM and the rest"),
		]);
		expect(warnings).toEqual([]);
		expect(railway?.data.pictures).toMatchObject({
			images: [{ name: "logo.bmp", type: "image/bmp" }],
			places: [{ image: 0, x: 1, y: 0 }],
		});
	});

	it.each([
		["on their own", []],
		["with a timetable alone", [text("line.ttb", "")]],
	])("refuses images %s", (_, files) => {
		expect(() => convertRailosFiles([...files, text("logo.png", "")])).toThrow(
			"Pick the .rly railway that uses these pictures",
		);
	});

	it("names the file the converter could not read", () => {
		expect(() =>
			convertRailosFiles([text("broken.rly", "v2.0\nnot a number\n")]),
		).toThrow(/^broken\.rly: /);
	});
});

describe("railosDownloadNames", () => {
	it("names the JSON files after the files they came from", () => {
		const result = convertRailosFiles([source(RLY), source(TTB)]);
		expect(railosDownloadNames(result)).toEqual({
			railway: "Lea Valley.railway.json",
			timetable: "Lea Valley Lines 2022.timetable.json",
		});
	});

	it("uses .yaml extensions when YAML is chosen", () => {
		const result = convertRailosFiles([source(RLY), source(TTB)]);
		expect(railosDownloadNames(result, "yaml")).toEqual({
			railway: "Lea Valley.railway.yaml",
			timetable: "Lea Valley Lines 2022.timetable.yaml",
		});
	});
});

describe("downloadRailosImport", () => {
	afterEach(() => vi.clearAllMocks());

	it("downloads both documents in the chosen format", async () => {
		const result = convertRailosFiles([source(RLY), source(TTB)]);
		await downloadRailosImport(result, "yaml");
		expect(downloadDocument).toHaveBeenCalledWith(
			result.railway?.data,
			"yaml",
			"Lea Valley.railway.yaml",
		);
		expect(downloadDocument).toHaveBeenCalledWith(
			result.timetable?.data,
			"yaml",
			"Lea Valley Lines 2022.timetable.yaml",
		);
	});
});

describe("openRailosImport", () => {
	afterEach(() => vi.clearAllMocks());

	it("replaces both documents in the chosen format", async () => {
		const blocked = { replaced: true, problem: "blocked" } as const;
		vi.mocked(replaceWork).mockResolvedValueOnce(blocked);
		const result = convertRailosFiles([source(TTB), source(RLY)]);

		expect(await openRailosImport(result, "yaml")).toEqual(blocked);
		expect(replaceWork).toHaveBeenCalledWith(
			{
				title: `Open ${RLY} and ${TTB}?`,
				confirm: "Replace and open",
				railway: { data: result.railway?.data, format: "yaml" },
				timetable: { data: result.timetable?.data, format: "yaml" },
			},
			"railosImport",
		);
		expect(showHome).toHaveBeenCalledOnce();
	});

	it("leaves the view alone when only a timetable was imported", async () => {
		await openRailosImport(convertRailosFiles([source(TTB)]));
		expect(replaceWork).toHaveBeenCalledOnce();
		expect(showHome).not.toHaveBeenCalled();
	});

	it("leaves the timetable alone when only a railway was imported", async () => {
		useImportNoticeStore.getState().show(["old.rly"], ["old warning"]);
		const result = convertRailosFiles([source(RLY)]);
		await openRailosImport(result);
		expect(replaceWork).toHaveBeenCalledWith(
			{
				title: `Open ${RLY}?`,
				confirm: "Replace and open",
				railway: { data: result.railway?.data, format: "json" },
			},
			"railosImport",
		);
		expect(useImportNoticeStore.getState().warnings).toEqual([]);
	});

	it("keeps the earlier import's warnings when the user keeps their work", async () => {
		vi.mocked(replaceWork).mockResolvedValueOnce({ replaced: false });
		useImportNoticeStore.getState().show(["old.rly"], ["old warning"]);
		await openRailosImport(convertRailosFiles([source(RLY)]));
		expect(useImportNoticeStore.getState().warnings).toEqual(["old warning"]);
		expect(showHome).not.toHaveBeenCalled();
	});
});
