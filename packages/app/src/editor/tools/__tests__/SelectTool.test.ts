import {
	createTrackData,
	ParapetType,
	Platform,
	SignalType,
} from "@rail-op-sim/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { SelectTool } from "#/editor/tools/SelectTool";
import { useEditorStore } from "#/store/editor-store";
import {
	addLine,
	at,
	type Harness,
	makeHarness,
	resetStores,
} from "./toolHarness";

const area = () => useEditorStore.getState().selectedArea;
const selected = () => useEditorStore.getState().selectedElement;

describe("SelectTool", () => {
	let h: Harness;
	let tool: SelectTool;

	beforeEach(() => {
		resetStores();
		h = makeHarness();
		addLine(h.map, 0, 2);
		tool = new SelectTool(h.ctx);
	});

	it("selects the track under the click", () => {
		tool.click(at(1, 0));
		expect(selected()).toMatchObject({
			gx: 1,
			gy: 0,
			title: "Straight · SH",
			track: { mainSpeed: 200, mainLength: 100, directionLabel: "Not set" },
			name: null,
		});
	});

	it("names a signal by its aspects", () => {
		h.map.addTrack(createTrackData("signal", SignalType.SIGNALLEFT), 5, 0);
		tool.click(at(5, 0));
		expect(selected()?.title).toContain("4-aspect");
	});

	it("picks the track in a cell shared with a platform, and offers its name", () => {
		h.map.addPlatform(Platform.UP, 1, 0);
		tool.click(at(1, 0));
		expect(selected()).toMatchObject({
			title: "Straight · SH",
			name: { kind: "platform", text: "" },
		});
	});

	it("selects a piece with no track, which has no speed or length", () => {
		h.map.createAddConcourse(4, 4);
		h.map.createAddNamedLocation(6, 6);
		h.map.createAddParapet(ParapetType.PARAPET1, 8, 8);

		tool.click(at(4, 4));
		expect(selected()).toMatchObject({
			title: "Concourse",
			track: null,
			name: { kind: "concourse" },
		});
		tool.click(at(6, 6));
		expect(selected()).toMatchObject({
			title: "Named Location",
			name: { kind: "namedLocation" },
		});
		tool.click(at(8, 8));
		expect(selected()).toMatchObject({ title: "Parapet", name: null });
	});

	it("a click on empty ground clears the selection", () => {
		tool.click(at(1, 0));
		tool.click(at(1, 5));
		expect(selected()).toBeNull();
	});

	it("keeps the selection when the pointer leaves the canvas", () => {
		tool.click(at(1, 0));
		tool.clear();
		expect(selected()).not.toBeNull();
	});

	it("outlines the selection, and drops the outline with it", () => {
		const stop = useEditorStore.subscribe((s, prev) =>
			tool.editorChanged(s, prev),
		);
		tool.click(at(1, 0));
		expect(h.layers.linkHighlight.setElementSelection).toHaveBeenLastCalledWith(
			expect.objectContaining({ gx: 1, gy: 0 }),
		);
		useEditorStore.getState().setTool("add");
		expect(h.layers.linkHighlight.setElementSelection).toHaveBeenLastCalledWith(
			null,
		);
		stop();
	});

	describe("dragging out an area", () => {
		const drag = (from: [number, number], to: [number, number]) => {
			tool.pointerDown(at(...from));
			tool.pointerMove(at(...to));
			return tool.release(at(...to), "drag");
		};

		it.each<[[number, number], [number, number]]>([
			[
				[0, 0],
				[3, 2],
			],
			[
				[3, 2],
				[0, 0],
			],
			[
				[0, 2],
				[3, 0],
			],
			[
				[3, 0],
				[0, 2],
			],
		])("from %j to %j selects the same cells", (from, to) => {
			expect(drag(from, to)).toBe(true);
			expect(area()).toEqual({ left: 0, bottom: 0, right: 3, top: 2 });
		});

		it("grows as the pointer moves, and holds the pointer", () => {
			tool.pointerDown(at(0, 0));
			expect(area()).toBeNull();
			expect(tool.pointerMove(at(1, 0))).toBe(true);
			expect(area()?.right).toBe(1);
			tool.pointerMove(at(4, 0));
			expect(area()?.right).toBe(4);
			tool.pointerMove(at(2, 0));
			expect(area()?.right).toBe(2);
		});

		it("takes the last position from the release", () => {
			tool.pointerDown(at(0, 0));
			tool.pointerMove(at(1, 0));
			tool.release(at(5, 1), "drag");
			expect(area()).toEqual({ left: 0, bottom: 0, right: 5, top: 1 });
		});

		it("leaves the selection alone until the press is more than a click", () => {
			tool.click(at(1, 0));
			tool.pointerDown(at(1, 0));
			// why: two pixels can cross into the next cell.
			const wobble = { ...at(2, 0), clientX: 12 };
			expect(tool.pointerMove(wobble)).toBe(false);
			expect(tool.release(wobble, "click")).toBe(false);
			expect(area()).toBeNull();
			expect(selected()).not.toBeNull();
		});

		it("keeps an area dragged back to where it began", () => {
			tool.pointerDown(at(1, 0));
			tool.pointerMove(at(3, 0));
			tool.pointerMove(at(1, 0));
			expect(tool.release(at(1, 0), "click")).toBe(true);
			expect(area()).toEqual({ left: 1, bottom: 0, right: 1, top: 0 });
		});

		it("clears a selected element, and a click clears the area", () => {
			tool.click(at(1, 0));
			drag([0, 0], [2, 1]);
			expect(selected()).toBeNull();
			tool.click(at(1, 0));
			expect(area()).toBeNull();
			expect(selected()).not.toBeNull();

			drag([0, 0], [2, 1]);
			tool.click(at(9, 9));
			expect(area()).toBeNull();
		});

		it("is not begun by the right button or during a pan", () => {
			tool.pointerDown(at(0, 0, 2));
			expect(tool.pointerMove(at(3, 0))).toBe(false);
			h.panning.value = true;
			tool.pointerDown(at(0, 0));
			expect(tool.pointerMove(at(3, 0))).toBe(false);
			expect(area()).toBeNull();
		});

		it("stops when the area is cleared under it", () => {
			const stop = useEditorStore.subscribe((s, prev) =>
				tool.editorChanged(s, prev),
			);
			tool.pointerDown(at(0, 0));
			tool.pointerMove(at(3, 0));
			expect(h.layers.linkHighlight.setAreaSelection).toHaveBeenLastCalledWith(
				area(),
			);
			useEditorStore.getState().setSelectedElement(null);
			expect(tool.pointerMove(at(4, 0))).toBe(false);
			expect(area()).toBeNull();
			expect(h.layers.linkHighlight.setAreaSelection).toHaveBeenLastCalledWith(
				null,
			);
			stop();
		});
	});

	it("does nothing on Apply with nothing selected", () => {
		tool.applyEdit({
			speedAndLength: { mainSpeed: 1, mainLength: 1 },
			name: null,
			aspect: null,
		});
		expect(h.commits).toEqual([]);
	});
});
