import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
	areaBetween,
	beginRecording,
	convertRailosRailway,
	convertRailosTimetable,
	copyArea,
	deleteArea,
	deserializeMap,
	endRecording,
	expandRepeats,
	Map as Map_,
	parseTimetable,
	placePiece,
	serializeMap,
	undoEntries,
	validateTimetable,
} from "@rail-op-sim/shared";
import { unorderedMap } from "@rail-op-sim/shared/testing";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const read = (name: string, encoding: "utf8" | "latin1" = "utf8") =>
	readFileSync(
		fileURLToPath(new URL(`../../../../../test-data/${name}`, import.meta.url)),
		encoding,
	);

describe("Lea Valley fixtures", () => {
	it("has a timetable that validates against its railway with no errors", () => {
		const map = new Map_();
		deserializeMap(parse(read("Lea Valley.railway.yaml")), map);
		const timetable = parseTimetable(
			parse(read("Lea Valley Lines 2022.timetable.yaml")),
		);

		const errors = validateTimetable(timetable, map).filter(
			(issue) => issue.severity === "error",
		);
		expect(errors).toEqual([]);
	});

	it("comes back exactly when a deleted area is undone", () => {
		const map = new Map_();
		deserializeMap(parse(read("Lea Valley.railway.yaml")), map);
		const xs: number[] = [];
		const ys: number[] = [];
		map.forEachTrack((track) => {
			xs.push(track.getLocationX());
			ys.push(track.getLocationY());
		});
		const [left, right] = [Math.min(...xs), Math.max(...xs)];
		const [bottom, top] = [Math.min(...ys), Math.max(...ys)];
		const before = serializeMap(map);

		for (let x = left; x < right; x += 25) {
			beginRecording();
			deleteArea(map, areaBetween(x, bottom, x + 30, (bottom + top) >> 1));
			const entries = endRecording();
			expect(entries.length).toBeGreaterThan(0);
			undoEntries(map, entries);
			expect(serializeMap(map)).toEqual(before);
		}

		deleteArea(map, areaBetween(left, bottom, right, top));
		expect(map.getTotalTrack()).toBe(0);
	});

	it("is the same after any area is cut and placed back", () => {
		const map = new Map_();
		deserializeMap(parse(read("Lea Valley.railway.yaml")), map);
		const before = unorderedMap(serializeMap(map));
		const areas = [areaBetween(2, -51, 113, -2)];
		// why: the portals in columns 2 and 113 are paired with each other, and a pair with one end in the area is not kept.
		for (let x = 3; x < 113; x += 22) {
			for (let y = -51; y < -2; y += 7) {
				areas.push(areaBetween(x, y, x + 21, y + 6));
			}
		}

		for (const area of areas) {
			const piece = copyArea(map, area, { names: true });
			map.deferPreferredDirectionRevalidation(() => {
				deleteArea(map, area);
				placePiece(map, piece, { x: area.left, y: area.bottom });
			});
			expect(unorderedMap(serializeMap(map)), JSON.stringify(area)).toEqual(
				before,
			);
		}
	});

	// The YAML pair was produced by converting the RailOS originals beside it,
	// so the converter must reproduce it field for field.
	it("is what the RailOS converter makes of the .rly", () => {
		const { map } = convertRailosRailway(read("Lea Valley.rly", "latin1"));
		expect(JSON.parse(JSON.stringify(serializeMap(map)))).toEqual(
			parse(read("Lea Valley.railway.yaml")),
		);
	});

	it("is what the RailOS converter makes of the .ttb", () => {
		const { timetable } = convertRailosTimetable(
			read("Lea Valley Lines 2022.ttb", "latin1"),
			{ title: "Lea Valley Lines 2022" },
		);
		expect(JSON.parse(JSON.stringify(timetable))).toEqual(
			parse(read("Lea Valley Lines 2022.timetable.yaml")),
		);
	});

	it("stays valid when every repeating service is expanded", () => {
		const map = new Map_();
		deserializeMap(parse(read("Lea Valley.railway.yaml")), map);
		const before = parseTimetable(
			parse(read("Lea Valley Lines 2022.timetable.yaml")),
		);
		const after = before.services
			.filter((service) => service.repeat)
			.reduce((tt, { ref }) => expandRepeats(tt, ref), before);

		expect(after.services).toHaveLength(841);
		expect(after.services.some((service) => service.repeat)).toBe(false);
		expect(validateTimetable(after, map)).toEqual(
			validateTimetable(before, map),
		);
	});
});
