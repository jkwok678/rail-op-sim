import { type Picture, Platform, type Text } from "@rail-op-sim/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { TextTool } from "#/editor/tools/TextTool";
import { pngImage } from "#/lib/__tests__/pictures.fixture";
import { gridToWorld } from "#/lib/grid";
import { useEditorStore } from "#/store/editor-store";
import { useTimetableStore } from "#/store/timetable-store";
import { defined } from "../../../lib/__tests__/test-helpers";
import {
	addLine,
	at,
	atWorld,
	type Harness,
	makeHarness,
	resetStores,
} from "./toolHarness";

const FONT = { family: "sans-serif", pointSize: 12 };

describe("TextTool", () => {
	let h: Harness;
	let tool: TextTool;

	beforeEach(() => {
		resetStores();
		useEditorStore.getState().setTool("text");
		h = makeHarness();
		tool = new TextTool(h.ctx);
	});

	/** Place a text and make the stub layer report it under every pointer. */
	function placeHitText(): Text {
		tool.placeText(64, -64, "Hello", FONT);
		const text = defined(h.map.getTextList()[0], "getTextList()[0]");
		h.layers.text.hitTest.mockReturnValue(text);
		return text;
	}

	it("a click on empty ground opens the dialog to place text there", () => {
		tool.click(atWorld(40, -10));
		expect(useEditorStore.getState().pendingText).toEqual({
			mode: "place",
			x: 40,
			y: -10,
		});
	});

	it("a click on a text opens it for editing", () => {
		const text = placeHitText();
		tool.click(atWorld(70, -64));
		expect(useEditorStore.getState().pendingText).toEqual({
			mode: "edit",
			tx: text.getLocationX(),
			ty: text.getLocationY(),
		});
	});

	it("a click on a platform track opens the naming dialog", () => {
		addLine(h.map, 0, 2);
		h.map.addPlatform(Platform.UP, 1, 0);
		tool.click(at(1, 0));
		expect(useEditorStore.getState().pendingNameTarget).toEqual({
			gx: 1,
			gy: 0,
			kind: "platform",
		});
	});

	it("places text at fractional grid coordinates that round-trip to the pixel", () => {
		tool.placeText(40, -16, "Hi", FONT);
		const text = defined(h.map.getTextList()[0], "getTextList()[0]");
		expect(gridToWorld(text.getLocationX(), text.getLocationY())).toEqual({
			x: 40,
			y: -16,
		});
		expect(h.commits.map((c) => c.label)).toEqual(["Add text"]);
	});

	it("a drag past the threshold moves the text, keeping the grab offset", () => {
		const text = placeHitText();
		tool.pointerDown(atWorld(70, -60));
		expect(tool.pointerMove(atWorld(100, -60))).toBe(true);
		expect(h.layers.text.moveTo).toHaveBeenCalledWith(text, 94, -64);

		expect(tool.release(atWorld(100, -60), "drag")).toBe(true);
		expect(gridToWorld(text.getLocationX(), text.getLocationY())).toEqual({
			x: 94,
			y: -64,
		});
		expect(h.commits.at(-1)?.label).toBe("Move text");
	});

	it("a sub-threshold release falls through to the click", () => {
		placeHitText();
		tool.pointerDown(atWorld(70, -60));
		h.layers.text.sync.mockClear();
		expect(tool.release(atWorld(71, -60), "click")).toBe(false);
		expect(h.layers.text.sync).toHaveBeenCalled();
		expect(h.commits.at(-1)?.label).toBe("Add text");
	});

	it("does not arm a drag while the viewport is panning", () => {
		placeHitText();
		h.panning.value = true;
		tool.pointerDown(atWorld(70, -60));
		expect(tool.pointerMove(atWorld(100, -60))).toBe(false);
	});

	it("leaving the canvas mid-drag restores the text where it was", () => {
		const text = placeHitText();
		const before = [text.getLocationX(), text.getLocationY()];
		tool.pointerDown(atWorld(70, -60));
		tool.pointerMove(atWorld(120, -60));
		h.layers.text.sync.mockClear();

		tool.clear();
		expect(h.layers.text.sync).toHaveBeenCalled();
		expect([text.getLocationX(), text.getLocationY()]).toEqual(before);
		expect(tool.pointerMove(atWorld(130, -60))).toBe(false);
	});

	it("right-click deletes the text under the pointer", () => {
		placeHitText();
		tool.rightClick(atWorld(70, -64, 2));
		expect(h.map.getTextList()).toHaveLength(0);
		expect(h.commits.at(-1)?.label).toBe("Delete text");
	});

	it("hover shows the move cursor over a text and the text cursor elsewhere", () => {
		tool.preview(atWorld(0, 0));
		expect(h.setCursor).toHaveBeenLastCalledWith("text");
		placeHitText();
		tool.preview(atWorld(70, -64));
		expect(h.setCursor).toHaveBeenLastCalledWith("move");
	});

	it("updating a text to empty deletes it", () => {
		const text = placeHitText();
		tool.updateTextAt(text.getLocationX(), text.getLocationY(), "  ");
		expect(h.map.getTextList()).toHaveLength(0);
	});

	it("names a platform track", () => {
		addLine(h.map, 0, 2);
		h.map.addPlatform(Platform.UP, 1, 0);
		tool.nameElementAt(1, 0, "Ashfield", "platform");
		expect(h.map.getTrackAt(1, 0)?.getNamed()).toBe(true);
		expect(h.commits.at(-1)?.label).toBe("Name element");
	});

	it("reset cancels a drag, whose text an undo may have removed", () => {
		placeHitText();
		tool.pointerDown(atWorld(70, -60));
		tool.reset();
		expect(tool.pointerMove(atWorld(100, -60))).toBe(false);
	});

	describe("pictures", () => {
		const image = pngImage("station");
		const editor = () => useEditorStore.getState();

		function placeHitPicture() {
			const picture = h.map.addPicture(image, 1, -1);
			h.layers.picture.hitTest.mockReturnValue(picture);
			return picture;
		}
		const placeOf = (picture: Picture) => [
			picture.getLocationX(),
			picture.getLocationY(),
		];

		it("each click places the chosen one by its top left corner, stored once", () => {
			editor().setLabelKind("picture");
			editor().setPictureToPlace(image);
			tool.click(atWorld(40, -16));
			editor().setPictureToPlace(pngImage("a copy of it"));
			tool.click(atWorld(80, 32));
			expect(h.map.getPictures().map(placeOf)).toEqual([
				[1.25, 0.5],
				[2.5, -1],
			]);
			expect(h.map.getPictureImages()).toEqual([image]);
			expect(h.commits).toEqual([
				{ label: "Add picture", refresh: { picture: true } },
				{ label: "Add picture", refresh: { picture: true } },
			]);
			expect(h.layers.picture.sync).toHaveBeenCalledTimes(2);
			expect(editor().pendingText).toBeNull();
		});

		it("a click does nothing until one is chosen", () => {
			editor().setLabelKind("picture");
			tool.click(atWorld(40, -16));
			expect(h.commits).toEqual([]);
			expect(editor().pendingText).toBeNull();
		});

		it("says why one that takes the railway over the limit is not placed", () => {
			const mb = 1024 * 1024;
			for (let i = 0; i < 5; i++) {
				h.map.addPicture(pngImage(`big ${i}`, i, 2 * mb), 0, 0);
			}
			editor().setLabelKind("picture");
			editor().setPictureToPlace(pngImage("one more", 9));
			tool.click(atWorld(0, 0));
			expect(h.map.getPictures()).toHaveLength(5);
			expect(useTimetableStore.getState().loadError).toContain(
				"“one more” takes the railway over 10 MB",
			);
		});

		it.each(["text", "picture"] as const)(
			"drags and removes one while adding a %s",
			(kind) => {
				editor().setLabelKind(kind);
				const picture = placeHitPicture();
				tool.pointerDown(atWorld(40, 40));
				expect(tool.pointerMove(atWorld(56, 24))).toBe(true);
				expect(h.layers.picture.moveTo).toHaveBeenCalledWith(picture, 48, 16);
				expect(h.layers.picture.moveGhost).toHaveBeenLastCalledWith(null);
				expect(placeOf(picture)).toEqual([1, -1]);
				expect(tool.release(atWorld(56, 24), "drag")).toBe(true);
				expect(placeOf(picture)).toEqual([1.5, -0.5]);

				tool.rightClick(atWorld(56, 24, 2));
				expect(h.map.getPictures()).toEqual([]);
				expect(h.commits.map((c) => c.label)).toEqual([
					"Move picture",
					"Delete picture",
				]);
			},
		);

		it("takes the text where the two overlap", () => {
			const text = placeHitText();
			const picture = placeHitPicture();
			tool.pointerDown(atWorld(70, -60));
			tool.release(atWorld(102, -60), "drag");
			expect(text.getLocationX()).toBe(3);
			expect(placeOf(picture)).toEqual([1, -1]);

			tool.click(atWorld(102, -60));
			expect(editor().pendingText?.mode).toBe("edit");

			tool.rightClick(atWorld(102, -60, 2));
			expect(h.map.getTextList()).toEqual([]);
			expect(h.map.getPictures()).toEqual([picture]);
		});

		it("puts one back when its drag is cut short", () => {
			const picture = placeHitPicture();
			tool.pointerDown(atWorld(40, 40));
			tool.pointerMove(atWorld(90, 90));
			tool.clear();
			expect(h.layers.picture.sync).toHaveBeenCalledOnce();
			expect(placeOf(picture)).toEqual([1, -1]);
		});

		it("the ghost takes the chosen image, and lies where a click would place it", () => {
			const before = editor();
			before.setLabelKind("picture");
			before.setPictureToPlace(image);
			before.setPixelStep(16);
			tool.editorChanged(editor(), before);
			expect(h.layers.picture.setGhost).toHaveBeenCalledExactlyOnceWith(image);
			tool.preview(atWorld(60, 5));
			expect(h.setCursor).toHaveBeenLastCalledWith("crosshair");
			expect(h.layers.picture.moveGhost).toHaveBeenLastCalledWith({
				x: 48,
				y: 16,
			});
			tool.clear();
			expect(h.layers.picture.moveGhost).toHaveBeenLastCalledWith(null);
		});

		it("steps place and move a picture by its corner", () => {
			editor().setLabelKind("picture");
			editor().setPictureToPlace(image);
			editor().setPixelStep(16);
			tool.click(atWorld(60, 5));
			const picture = defined(h.map.getPictures()[0]);
			expect(placeOf(picture)).toEqual([1.5, -0.5]);

			h.layers.picture.hitTest.mockReturnValue(picture);
			editor().setPixelStep(4);
			tool.pointerDown(atWorld(50, 20));
			tool.pointerMove(atWorld(61, 20));
			expect(h.layers.picture.moveTo).toHaveBeenLastCalledWith(picture, 56, 16);
			tool.release(atWorld(61, 20), "drag");
			expect(placeOf(picture)).toEqual([1.75, -0.5]);
		});
	});

	it("steps place and move a text on the middle line of its row", () => {
		useEditorStore.getState().setPixelStep(16);
		tool.click(atWorld(40, -50));
		expect(useEditorStore.getState().pendingText).toEqual({
			mode: "place",
			x: 32,
			y: -64,
		});
		const text = placeHitText();
		tool.pointerDown(atWorld(70, -60));
		tool.pointerMove(atWorld(100, -80));
		expect(h.layers.text.moveTo).toHaveBeenLastCalledWith(text, 96, -96);
		tool.release(atWorld(100, -80), "drag");
		expect([text.getLocationX(), text.getLocationY()]).toEqual([3, 3]);
	});
});
