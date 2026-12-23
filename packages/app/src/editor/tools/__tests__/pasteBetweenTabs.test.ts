// @vitest-environment jsdom
import { Platform, StraightType } from "@rail-op-sim/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setElementName } from "#/editor/nameable";
import { SelectTool } from "#/editor/tools/SelectTool";
import { useEditorStore } from "#/store/editor-store";
import { useTimetableStore } from "#/store/timetable-store";
import { addLine, at, makeHarness, resetStores } from "./toolHarness";

const editor = () => useEditorStore.getState();

/** A tab with a railway of its own. The editor store is shared, so only one tab may hold a piece at a time. */
function openTab() {
	const { ctx, map } = makeHarness();
	const tool = new SelectTool(ctx);
	return {
		map,
		tool,
		copy(width: number, how: "cut" | "copy" = "copy") {
			editor().setSelectedArea({
				left: 0,
				bottom: 0,
				right: width - 1,
				top: 0,
			});
			tool.pickUpArea(how);
		},
		pasted() {
			tool.dropPiece();
			tool.paste();
			const { heldPiece } = editor();
			tool.dropPiece();
			return heldPiece && [heldPiece.width, heldPiece.height];
		},
	};
}

type Tab = ReturnType<typeof openTab>;

describe("Paste between tabs", () => {
	let a: Tab;
	let b: Tab;

	beforeEach(() => {
		localStorage.clear();
		resetStores();
		a = openTab();
		b = openTab();
		addLine(a.map, 0, 3);
		addLine(b.map, 0, 3);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it.each(["cut", "copy"] as const)(
		"places a %s from another tab, without names, in one that never copied",
		(how) => {
			a.map.addPlatform(Platform.UP, 0, 0);
			setElementName(a.map, 0, 0, "platform", "Alton");
			expect(a.map.getTextList()).toHaveLength(1);
			const before = a.map.getTotalTrack();
			a.copy(2, how);
			a.tool.dropPiece();

			const empty = openTab();
			empty.tool.paste();
			expect(editor().heldPiece).toMatchObject({ moving: false, width: 2 });
			empty.tool.click(at(20, 5));
			expect(empty.map.getTotalTrack()).toBe(2);
			expect(empty.map.getTextList()).toHaveLength(0);
			expect(a.map.getTotalTrack()).toBe(before);
		},
	);

	it("says when a copy is too big for other tabs, until one is not", () => {
		const loadError = () => useTimetableStore.getState().loadError;
		vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
			throw new DOMException("full", "QuotaExceededError");
		});
		a.copy(2);
		expect(loadError()).toMatch(/not in another tab/);
		expect(a.pasted()).toEqual([2, 1]);
		a.copy(2);
		expect(loadError()).toBeNull();
	});

	it("pastes nothing when no tab has copied", () => {
		expect(a.pasted()).toBeNull();
	});

	it("pastes the last copy, whichever tab it came from, and again after that", () => {
		a.copy(1);
		b.copy(2);
		expect(b.pasted()).toEqual([2, 1]);
		expect(a.pasted()).toEqual([2, 1]);
		expect(a.pasted()).toEqual([2, 1]);
		a.copy(3);
		expect(a.pasted()).toEqual([3, 1]);
		expect(b.pasted()).toEqual([3, 1]);
	});

	it("keeps its own copy when the entry is damaged", () => {
		a.copy(2);
		for (const key of Object.keys(localStorage)) localStorage.setItem(key, "{");
		expect(a.pasted()).toEqual([2, 1]);
		expect(b.pasted()).toBeNull();
	});

	it("keeps its own copy when it does not fit in storage", () => {
		b.copy(1);
		vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
			throw new DOMException("full", "QuotaExceededError");
		});
		a.copy(3);
		expect(a.pasted()).toEqual([3, 1]);
		expect(b.pasted()).toEqual([1, 1]);
		b.copy(2);
		expect(a.pasted()).toEqual([2, 1]);
	});

	it("copies, turns and pastes in one tab when storage is blocked", () => {
		vi.stubGlobal("localStorage", undefined);
		a.copy(3);
		a.tool.turn("right");
		expect(a.pasted()).toEqual([1, 3]);
		expect(b.pasted()).toBeNull();
	});

	it("reads storage on paste only", () => {
		a.copy(2);
		const parse = vi.spyOn(JSON, "parse");
		const getItem = vi.spyOn(Storage.prototype, "getItem");
		b.tool.pointerMove(at(1, 1));
		b.tool.click(at(1, 0));
		b.tool.refresh();
		expect(getItem).not.toHaveBeenCalled();
		b.pasted();
		b.pasted();
		expect(parse).toHaveBeenCalledTimes(1);
	});

	describe("turning", () => {
		it("gives the other tab the piece as it is in the hand", () => {
			a.copy(3);
			a.tool.turn("right");
			b.tool.paste();
			expect(editor().heldPiece).toMatchObject({ width: 1, height: 3 });
			b.tool.click(at(20, 5));
			expect(b.map.getTrackAt(20, 5)?.data.subtype).toBe(
				StraightType.STRAIGHTV,
			);
		});

		it("does not replace what the other tab has copied since", () => {
			a.copy(3);
			b.copy(2);
			a.tool.turn("right");
			expect(b.pasted()).toEqual([2, 1]);
			expect(a.pasted()).toEqual([2, 1]);
		});

		it("turns a piece from the other tab for both", () => {
			a.copy(3);
			a.tool.dropPiece();
			b.tool.paste();
			b.tool.turn("left");
			expect(b.pasted()).toEqual([1, 3]);
			expect(a.pasted()).toEqual([1, 3]);
		});
	});
});
