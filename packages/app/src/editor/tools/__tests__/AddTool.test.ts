import {
	BridgeUnderpassType,
	createTrackData,
	ParapetType,
	Platform,
	SignalAspect,
	SignalType,
	StraightType,
	serializeMap,
} from "@rail-op-sim/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { AddTool } from "#/editor/tools/AddTool";
import type { Piece } from "#/editor/tools/placePiece";
import { gridToWorld } from "#/lib/grid";
import { useEditorStore } from "#/store/editor-store";
import { at, type Harness, makeHarness, resetStores } from "./toolHarness";

function pick(
	kind: "straight" | "platform" | "levelCrossing",
	subtype: string,
) {
	const editor = useEditorStore.getState();
	editor.setTool("add");
	editor.selectKind(kind);
	editor.selectSubtype(subtype);
}

const FONT = { family: "Arial", pointSize: 12 };
const STRAIGHT_H = () => createTrackData("straight", StraightType.STRAIGHTH);

describe("AddTool", () => {
	let h: Harness;
	let tool: AddTool;

	beforeEach(() => {
		resetStores();
		h = makeHarness();
		tool = new AddTool(h.ctx);
	});

	it("places the selected track on the clicked cell as one undoable step", () => {
		pick("straight", StraightType.STRAIGHTH);
		tool.click(at(2, 3));

		expect(h.map.getTrackAt(2, 3)?.data.kind).toBe("straight");
		expect(h.commits.map((c) => c.label)).toEqual(["Add straight track"]);
		expect(h.layers.track.upsertCell).toHaveBeenCalledWith(
			StraightType.STRAIGHTH,
			2,
			3,
			undefined,
		);
		expect(h.publishTrackStatus).toHaveBeenCalled();
	});

	it("skips a cell another track already occupies without redrawing it", () => {
		pick("straight", StraightType.STRAIGHTH);
		tool.click(at(0, 0));
		h.layers.track.upsertCell.mockClear();

		pick("straight", StraightType.STRAIGHTV);
		tool.click(at(0, 0));
		expect(h.layers.track.upsertCell).not.toHaveBeenCalled();
		expect(h.map.getTrackAt(0, 0)?.data.subtype).toBe(StraightType.STRAIGHTH);
	});

	it("does nothing with no palette selection", () => {
		useEditorStore.getState().setTool("add");
		tool.click(at(0, 0));
		expect(h.map.getTrackAt(0, 0)).toBeNull();
		expect(h.commits).toHaveLength(0);
	});

	it("places a parapet and leaves a non-parapet subtype unplaced", () => {
		const editor = useEditorStore.getState();
		editor.setTool("add");
		editor.selectKind("parapet");
		editor.selectSubtype(ParapetType.PARAPET3);
		tool.click(at(4, 5));

		expect(h.map.getParapetAt(4, 5)?.getParapetType()).toBe(
			ParapetType.PARAPET3,
		);
		expect(h.commits.at(-1)?.label).toBe("Add parapet");

		editor.selectSubtype("NOT_A_PARAPET");
		tool.click(at(6, 6));
		expect(h.map.getParapetAt(6, 6)).toBeNull();
		expect(h.map.getParapetAt(4, 5)?.getParapetType()).toBe(
			ParapetType.PARAPET3,
		);
	});

	it("places a platform on an existing track", () => {
		pick("straight", StraightType.STRAIGHTH);
		tool.click(at(0, 0));
		pick("platform", "PLATFORM_UP_SET");
		tool.click(at(0, 0));

		expect(h.map.getTrackAt(0, 0)?.hasPlatform()).toBe(true);
		expect(h.commits.at(-1)?.label).toBe("Add platform");
		expect(h.layers.element.sync).toHaveBeenCalled();
	});

	it("right-click removes the platform before the track under it", () => {
		pick("straight", StraightType.STRAIGHTH);
		tool.click(at(0, 0));
		h.map.addPlatform(Platform.UP, 0, 0);

		tool.rightClick(at(0, 0, 2));
		expect(h.map.getTrackAt(0, 0)?.hasPlatform()).toBe(false);
		expect(h.map.getTrackAt(0, 0)).not.toBeNull();

		tool.rightClick(at(0, 0, 2));
		expect(h.map.getTrackAt(0, 0)).toBeNull();
		expect(h.layers.track.removeCell).toHaveBeenCalledWith(0, 0);
		expect(h.commits.map((c) => c.label)).toContain("Delete element");
	});

	it("right-click keeps a station's name until its last part goes", () => {
		for (const x of [0, 1]) h.map.createAddConcourse(x, 0);
		h.map.addTrack(
			createTrackData("bridgeUnderpass", BridgeUnderpassType.BRIDGE1),
			2,
			0,
		);
		const label = h.map.createAddText(0, 2, "Alton", {
			family: "Arial",
			pointSize: 12,
		});
		h.map.linkLocalText(0, 0, label);
		expect(h.map.getTrackAt(2, 0)?.getText()).toBe(label);

		tool.rightClick(at(0, 0, 2));
		expect(h.map.getConcourseAt(0, 0)).toBeNull();
		expect(h.map.getConcourseAt(1, 0)?.getText()).toBe(label);
		tool.rightClick(at(2, 0, 2));
		expect(h.map.getConcourseAt(1, 0)?.getText()).toBe(label);
		tool.rightClick(at(1, 0, 2));
		expect(h.map.getTextList()).toEqual([]);
	});

	it("right-click takes a named location first, and leaves the track", () => {
		h.map.addTrack(createTrackData("straight", StraightType.STRAIGHTH), 0, 0);
		h.map.createAddNamedLocation(0, 0);
		tool.rightClick(at(0, 0, 2));
		expect(h.map.getNamedLocationAt(0, 0)).toBeNull();
		expect(h.map.getTrackAt(0, 0)).not.toBeNull();
	});

	it("right-click on an empty cell redraws nothing", () => {
		tool.rightClick(at(5, 5, 2));
		expect(h.layers.track.removeCell).not.toHaveBeenCalled();
		expect(h.publishTrackStatus).not.toHaveBeenCalled();
	});

	it("shows a crosshair only once something is selected", () => {
		useEditorStore.getState().setTool("add");
		expect(tool.cursor()).toBe("");
		pick("straight", StraightType.STRAIGHTH);
		expect(tool.cursor()).toBe("crosshair");
	});

	it("builds a ghost for the selection and snaps it to the hovered cell", () => {
		pick("straight", StraightType.STRAIGHTH);
		tool.refresh();
		expect(h.ghost.children).toHaveLength(1);

		tool.preview(at(4, -1));
		const { x, y } = gridToWorld(4, -1);
		expect(h.ghost.visible).toBe(true);
		expect(h.ghost.position.x).toBe(x);
		expect(h.ghost.position.y).toBe(y);

		tool.clear();
		expect(h.ghost.visible).toBe(false);
	});

	it("keeps one ghost sprite across refreshes and drops it on deactivate", () => {
		pick("straight", StraightType.STRAIGHTH);
		tool.refresh();
		tool.refresh();
		expect(h.ghost.children).toHaveLength(1);

		tool.invalidate();
		tool.refresh();
		expect(h.ghost.children).toHaveLength(1);

		tool.deactivate();
		expect(h.ghost.children).toHaveLength(0);
		expect(h.ghost.visible).toBe(false);
	});

	it("places a signal with the chosen aspect", () => {
		const editor = useEditorStore.getState();
		editor.setTool("add");
		editor.selectKind("signal");
		editor.setAspect(SignalAspect.TWO_ASPECT);
		editor.selectSubtype(SignalType.SIGNALLEFT);
		tool.click(at(0, 0));

		expect(h.map.getTrackAt(0, 0)?.getAspect()).toBe(SignalAspect.TWO_ASPECT);
		expect(h.layers.track.upsertCell).toHaveBeenCalledWith(
			SignalType.SIGNALLEFT,
			0,
			0,
			SignalAspect.TWO_ASPECT,
		);
	});

	describe("filling an area", () => {
		const AREA = { left: 0, bottom: 0, right: 2, top: 1 };
		const piece = (kind: Piece["kind"], subtype: string): Piece => ({
			kind,
			subtype,
			aspect: SignalAspect.THREE_ASPECT,
		});
		const STRAIGHT = piece("straight", StraightType.STRAIGHTH);

		it("fills every empty cell in one commit, and leaves the rest alone", () => {
			h.map.addTrack(createTrackData("straight", StraightType.STRAIGHTV), 0, 0);
			h.map.createAddConcourse(1, 1);

			expect(tool.fillArea(AREA, STRAIGHT)).toBe(true);
			expect(h.map.getTotalTrack()).toBe(5);
			expect(h.map.getTrackAt(0, 0)?.data.subtype).toBe(StraightType.STRAIGHTV);
			expect(h.map.getTrackAt(1, 1)).toBeNull();
			expect(h.map.getConcourseAt(1, 1)).not.toBeNull();
			expect(h.commits.map((c) => c.label)).toEqual(["Fill area"]);
			expect(h.layers.track.sync).toHaveBeenCalledTimes(1);
			expect(h.publishTrackStatus).toHaveBeenCalledTimes(1);
		});

		it("gives signals the chosen aspect", () => {
			tool.fillArea(AREA, piece("signal", SignalType.SIGNALUP));
			const signals = h.map.getTracksOfKind("signal");
			expect(signals).toHaveLength(6);
			for (const signal of signals) {
				expect(signal.getAspect()).toBe(SignalAspect.THREE_ASPECT);
			}
		});

		it("puts platforms only where the track takes them", () => {
			h.map.addTrack(STRAIGHT_H(), 0, 0);
			h.map.addTrack(createTrackData("straight", StraightType.STRAIGHTV), 1, 0);
			h.map.addTrack(STRAIGHT_H(), 2, 0);
			h.map.addLevelCrossing(2, 0);

			expect(tool.fillArea(AREA, piece("platform", "PLATFORM_UP_SET"))).toBe(
				true,
			);
			expect(h.map.getTrackAt(0, 0)?.hasPlatform()).toBe(true);
			expect(h.map.getTrackAt(1, 0)?.hasPlatform()).toBe(false);
			expect(h.map.getTrackAt(2, 0)?.hasPlatform()).toBe(false);
			expect(h.map.getTotalTrack()).toBe(3);
		});

		it("puts named locations on empty cells and on track that takes them", () => {
			h.map.addTrack(STRAIGHT_H(), 0, 0);
			h.map.addPlatform(Platform.UP, 0, 0);
			h.map.addTrack(STRAIGHT_H(), 1, 0);

			tool.fillArea(AREA, piece("namedLocation", "NAMEDLOCATION_SET"));
			expect(h.map.getNamedLocationAt(0, 0)).toBeNull();
			expect(h.map.getNamedLocationAt(1, 0)).not.toBeNull();
			expect(h.map.getNamedLocationList()).toHaveLength(5);
		});

		it("does the same to each cell as a click", () => {
			const clicked = makeHarness();
			const clickTool = new AddTool(clicked.ctx);
			for (const map of [h.map, clicked.map]) {
				map.createAddConcourse(3, 0);
				map.createAddLinkText(3, 0, "Ayton", true, FONT);
			}
			const editor = useEditorStore.getState();
			editor.setTool("add");
			editor.selectKind("concourse");
			editor.selectSubtype("CONCOURSE_SET");
			for (const gx of [0, 1, 2]) {
				for (const gy of [0, 1]) clickTool.click(at(gx, gy));
			}

			tool.fillArea(AREA, piece("concourse", "CONCOURSE_SET"));
			expect(serializeMap(h.map)).toEqual(serializeMap(clicked.map));
			expect(h.map.getConcourseAt(0, 1)?.getNamed()).toBe(true);
		});

		it("reports that nothing could be placed, and changes nothing", () => {
			h.map.createAddConcourse(0, 0);
			const before = serializeMap(h.map);
			const cell = { left: 0, bottom: 0, right: 0, top: 0 };
			for (const refused of [
				STRAIGHT,
				piece("concourse", "CONCOURSE_SET"),
				piece("parapet", ParapetType.PARAPET1),
				piece("namedLocation", "NAMEDLOCATION_SET"),
				piece("platform", "PLATFORM_UP_SET"),
			]) {
				expect(tool.fillArea(cell, refused), refused.kind).toBe(false);
			}
			expect(serializeMap(h.map)).toEqual(before);
		});

		it("never fills with level crossings", () => {
			h.map.addTrack(STRAIGHT_H(), 0, 0);
			expect(tool.fillArea(AREA, piece("levelCrossing", "LEVELCROSSING"))).toBe(
				false,
			);
			expect(h.map.getTrackAt(0, 0)?.hasLevelCrossing()).toBe(false);
		});
	});
});
