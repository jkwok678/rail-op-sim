import { describe, expect, it } from "vitest";
import {
	CELL,
	line,
	linkedLine,
	nameCells,
	place,
} from "../../../../sim/__tests__/fixtures";
import { NamedLocation, Text } from "../../../element";
import { Map_ } from "../../../map/map";
import { countPlatforms } from "../platforms";

describe("countPlatforms", () => {
	it("counts a platform four tracks long as one, and an unnamed piece between as a break", () => {
		const map = line("X-PPPP-PX");
		nameCells(map, [2, 3, 4, 5, 7], "Alpha");
		expect(countPlatforms(map)).toEqual(new Map([["Alpha", 2]]));
	});

	it("keeps joined platforms with different names apart", () => {
		const map = line("XPPX", { 1: "Alpha", 2: "Beta" });
		expect([...countPlatforms(map)]).toEqual([
			["Alpha", 1],
			["Beta", 1],
		]);
	});

	it("counts tracks that lie side by side as two", () => {
		const map = new Map_();
		for (const gy of [0, 1]) {
			for (const gx of [0, 1]) {
				place(map, gx, gy, "straight", "STRAIGHTH", true);
			}
			nameCells(map, [0, 1], "Alpha", gy);
		}
		expect(countPlatforms(map).get("Alpha")).toBe(2);
	});

	it("does not follow a diagonal", () => {
		const map = new Map_();
		const name = new Text(0, 0, "Alpha", { family: "serif", pointSize: 12 });
		// why: these two are joined only from the top right of the first to the bottom left of the second.
		for (const [at, curve] of ["CURVE4", "CURVE1"].entries()) {
			place(map, at, at, "curved", curve);
			const location = new NamedLocation(at * CELL, at * CELL);
			location.setText(name);
			map.addNamedLocation(location);
		}
		expect(countPlatforms(map)).toEqual(new Map([["Alpha", 2]]));
	});

	it("counts an exit with a name as one", () => {
		const map = line("X-P-X", { 2: "Alpha" });
		nameCells(map, [0], "Alpha");
		nameCells(map, [4], "East");
		expect(countPlatforms(map)).toEqual(
			new Map([
				["Alpha", 2],
				["East", 1],
			]),
		);
	});

	it("does not count a bridge named after its station", () => {
		const map = line("X-P--X", { 2: "Alpha" });
		place(map, 4, 1, "bridgeUnderpass", "UNDERPASS1");
		nameCells(map, [4], "Alpha", 1);
		expect(countPlatforms(map)).toEqual(new Map([["Alpha", 1]]));
	});

	it("leaves out a railway with no names", () => {
		expect(countPlatforms(linkedLine()).size).toBe(0);
	});
});
