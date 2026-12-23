import { Map as RailMap } from "@rail-op-sim/shared";
import { describe, expect, it, vi } from "vitest";
import { addLine } from "#/editor/tools/__tests__/toolHarness";
import {
	FIT_EXTENT,
	FIT_PADDING,
	fitToView,
	frameCells,
	goHome,
	uncoveredWidth,
	type ZoomableViewport,
	zoomIn,
	zoomOut,
} from "#/lib/viewportActions";
import { cellsRect } from "#/lib/worldRect";
import {
	DEFAULT_MAX_ZOOM,
	DEFAULT_MIN_ZOOM,
	ZOOM_BUTTON_STEP,
} from "#/lib/zoomConstants";

const stub = (zoom: number) => ({
	state: { zoom },
	zoomTo: vi.fn(),
});

describe("zoomIn", () => {
	it("steps up by one button step", () => {
		const vp = stub(1);
		zoomIn(vp);
		expect(vp.zoomTo).toHaveBeenCalledWith(1 + ZOOM_BUTTON_STEP);
	});

	it("clamps at the maximum rather than overshooting", () => {
		const vp = stub(DEFAULT_MAX_ZOOM);
		zoomIn(vp);
		expect(vp.zoomTo).toHaveBeenCalledWith(DEFAULT_MAX_ZOOM);
	});
});

describe("zoomOut", () => {
	it("steps down by one button step", () => {
		const vp = stub(1);
		zoomOut(vp);
		expect(vp.zoomTo).toHaveBeenCalledWith(1 - ZOOM_BUTTON_STEP);
	});

	it("clamps at the minimum rather than undershooting", () => {
		const vp = stub(DEFAULT_MIN_ZOOM);
		zoomOut(vp);
		expect(vp.zoomTo).toHaveBeenCalledWith(DEFAULT_MIN_ZOOM);
	});
});

describe("fitToView", () => {
	const canvas = () => ({
		map: new RailMap(),
		viewport: { fitToView: vi.fn(), frame: vi.fn() },
	});

	it("frames a railway far from the origin", () => {
		const { map, viewport } = canvas();
		addLine(map, 101, 103);
		fitToView({ map, viewport });
		expect(viewport.frame).toHaveBeenCalledWith(
			{ left: 3184, top: -16, right: 3344, bottom: 16 },
			FIT_PADDING,
		);
		expect(viewport.fitToView).not.toHaveBeenCalled();
	});

	it("uses the framing the app opens with when the map is empty", () => {
		const { map, viewport } = canvas();
		fitToView({ map, viewport });
		expect(viewport.fitToView).toHaveBeenCalledWith(FIT_EXTENT, FIT_PADDING);
		expect(viewport.frame).not.toHaveBeenCalled();
	});
});

describe("goHome", () => {
	const canvas = () => ({
		map: new RailMap(),
		viewport: { fitToView: vi.fn(), frame: vi.fn() },
	});

	it("frames the saved view, wherever the railway is", () => {
		const { map, viewport } = canvas();
		addLine(map, 101, 103);
		map.setHome({ left: -1, bottom: -2, right: 3, top: 0.5 });
		goHome({ map, viewport });
		expect(viewport.frame).toHaveBeenCalledExactlyOnceWith(
			{ left: -32, top: -16, right: 96, bottom: 64 },
			FIT_PADDING,
		);
	});

	it("frames the whole railway when no view was saved", () => {
		const { map, viewport } = canvas();
		addLine(map, 101, 103);
		goHome({ map, viewport });
		expect(viewport.frame).toHaveBeenCalledExactlyOnceWith(
			{ left: 3184, top: -16, right: 3344, bottom: 16 },
			FIT_PADDING,
		);
	});
});

// The hotkeys fire against whatever the singleton controller has, which is null
// until pixi has mounted — a key pressed during startup must not throw.
describe("with no viewport yet", () => {
	it("is a no-op", () => {
		const absent: ZoomableViewport | null = null;
		expect(() => {
			zoomIn(absent);
			zoomOut(absent);
			fitToView(null);
			goHome(null);
			zoomIn(undefined);
		}).not.toThrow();
	});
});

describe("framing cells", () => {
	it("bounds the cells' outer edges in world pixels, +Y down", () => {
		expect(cellsRect([])).toBeNull();
		expect(
			cellsRect([
				{ gx: -1, gy: 2 },
				{ gx: 3, gy: -1 },
			]),
		).toEqual({ left: -48, top: -80, right: 112, bottom: 48 });
	});

	it("frames the cells with the standard padding", () => {
		const frame = vi.fn();
		frameCells({ frame }, [{ gx: 0, gy: 0 }]);
		expect(frame).toHaveBeenCalledWith(
			{ left: -16, top: -16, right: 16, bottom: 16 },
			FIT_PADDING,
		);
		frameCells({ frame }, []);
		expect(frame).toHaveBeenCalledTimes(1);
	});
});

describe("uncoveredWidth", () => {
	it("is what the side panel leaves of the map", () => {
		const map = { left: 0, width: 800 };
		expect(uncoveredWidth(map)).toBe(800);
		expect(uncoveredWidth(map, 416)).toBe(416);
		expect(uncoveredWidth(map, 800)).toBe(800);
	});

	it("is the whole map when the panel leaves too little of it", () => {
		expect(uncoveredWidth({ left: 0, width: 390 }, 6)).toBe(390);
	});
});
