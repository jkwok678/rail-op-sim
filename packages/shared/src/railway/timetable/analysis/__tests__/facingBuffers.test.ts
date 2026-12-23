import { describe, expect, it } from "vitest";
import {
	CELL,
	cell,
	line,
	nameCells,
	passingLoop,
	place,
} from "../../../../sim/__tests__/fixtures";
import { Map_ } from "../../../map/map";
import { facesBuffers } from "../facingBuffers";

/** why: points at 2, a siding above and buffers at the right-hand end. */
function siding(points: "SWITCH1" | "SWITCH2"): Map_ {
	const map = new Map_();
	place(map, 0, 0, "straight", "STRAIGHTH");
	place(map, 1, 0, "straight", "STRAIGHTH");
	place(map, 2, 0, "switch", points);
	place(map, 3, 0, "straight", "STRAIGHTH");
	place(map, 4, 0, "buffer", "BUFFERRIGHT");
	return map;
}

describe("facesBuffers", () => {
	it("follows the track the train faces, not the track behind it", () => {
		const map = line("X----]");
		expect(facesBuffers(map, cell(1), cell(2))).toBe(true);
		expect(facesBuffers(map, cell(2), cell(1))).toBe(false);
	});

	it("reports a train already standing at the buffers", () => {
		expect(facesBuffers(line("X-PP]"), cell(3), cell(4))).toBe(true);
	});

	it("goes on past the place the train starts at, but stops at another", () => {
		const map = line("X-PPPP]", { 5: "Beta" });
		nameCells(map, [2, 3, 4], "Alpha");
		expect(facesBuffers(map, cell(2), cell(3))).toBe(false);
		const alone = line("X-PPPP]");
		nameCells(alone, [2, 3, 4, 5], "Alpha");
		expect(facesBuffers(alone, cell(2), cell(3))).toBe(true);
	});

	it("stops at points that could lead two ways, and passes those that lead one way", () => {
		expect(facesBuffers(siding("SWITCH1"), cell(0), cell(1))).toBe(false);
		expect(facesBuffers(siding("SWITCH2"), cell(0), cell(1))).toBe(true);
		expect(facesBuffers(passingLoop(), cell(3), cell(4))).toBe(false);
	});

	it("crosses linked track", () => {
		const map = new Map_();
		place(map, 0, 0, "straight", "STRAIGHTH");
		place(map, 1, 0, "straight", "STRAIGHTH");
		place(map, 2, 0, "linked", "LINKRIGHT");
		place(map, 0, 3, "linked", "LINKLEFT");
		place(map, 1, 3, "buffer", "BUFFERRIGHT");
		expect(facesBuffers(map, cell(0), cell(1))).toBe(false);
		map.connectTwoLinkedTracks(2 * CELL, 0);
		map.connectTwoLinkedTracks(0, 3 * CELL);
		expect(facesBuffers(map, cell(0), cell(1))).toBe(true);
	});

	it("gives up on a circle", () => {
		const map = new Map_();
		place(map, 0, 1, "curved", "TIGHTCURVE1");
		place(map, 1, 1, "curved", "TIGHTCURVE2");
		place(map, 0, 0, "curved", "TIGHTCURVE3");
		place(map, 1, 0, "curved", "TIGHTCURVE4");
		expect(facesBuffers(map, cell(0), cell(1))).toBe(false);
	});
});
