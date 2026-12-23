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

	it("does nothing on Apply with nothing selected", () => {
		tool.applyEdit({
			speedAndLength: { mainSpeed: 1, mainLength: 1 },
			name: null,
			aspect: null,
		});
		expect(h.commits).toEqual([]);
	});
});
