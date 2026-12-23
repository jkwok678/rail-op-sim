import { describe, expect, it, vi } from "vitest";
import { linkedLine } from "../../sim/__tests__/fixtures";
import {
	beginRecording,
	endRecording,
	redoEntries,
	undoEntries,
} from "../effect-journal";
import {
	BridgeUnderpassType,
	CrossoverType,
	DirectedType,
	ExitType,
	ParapetType,
	Platform,
	StraightType,
	SwitchType,
} from "../enums";
import { Map_ } from "../map";
import {
	allowBothDirections,
	areaBetween,
	deleteArea,
	deleteCell,
	isInArea,
	setAreaValues,
} from "../map/area";
import {
	collectPreferredDirectionIssues,
	setPreferredDirectionsAlongPath,
} from "../map/map-connectivity";
import { serializeMap } from "../map/map-serialization";
import { createTrackData } from "../track/track-factory";
import type { FontInfo } from "../types";
import { defined, trackAt } from "./test-helpers";

const FONT: FontInfo = { family: "Arial", pointSize: 12 };

function newMap(): Map_ {
	const map = new Map_();
	map.setImageSize(1);
	return map;
}

const straight = () => createTrackData("straight", StraightType.STRAIGHTH);

/** A named station of four platforms on row 0, a concourse above, and a label two rows up. */
function stationMap() {
	const map = newMap();
	for (let x = 0; x < 4; x++) {
		map.addTrack(straight(), x, 0);
		map.addPlatform(Platform.UP, x, 0);
	}
	map.createAddConcourse(1, 1);
	const label = map.createAddText(0.4, 2.3, "Alton", FONT);
	map.linkLocalText(0, 0, label);
	expect(map.getConcourseAt(1, 1)?.getText()).toBe(label);
	return { map, label };
}

describe("areaBetween", () => {
	it.each([
		[0, 1, 3, 5],
		[3, 5, 0, 1],
		[0, 5, 3, 1],
		[3, 1, 0, 5],
	])("gives one area from corners (%i, %i) and (%i, %i)", (x1, y1, x2, y2) => {
		expect(areaBetween(x1, y1, x2, y2)).toEqual({
			left: 0,
			bottom: 1,
			right: 3,
			top: 5,
		});
	});
});

describe("isInArea", () => {
	const area = areaBetween(-1, -1, 2, 1);

	it("includes every edge", () => {
		expect(isInArea(area, -1, -1)).toBe(true);
		expect(isInArea(area, 2, 1)).toBe(true);
		expect(isInArea(area, 3, 0)).toBe(false);
		expect(isInArea(area, 0, -2)).toBe(false);
	});

	it("counts a label as in the cell it is drawn in", () => {
		expect(isInArea(area, 2.4, 1.4)).toBe(true);
		expect(isInArea(area, 2.6, 0)).toBe(false);
		expect(isInArea(area, 0, 1.6)).toBe(false);
	});
});

describe("deleteCell", () => {
	it("keeps the name on the rest of a station", () => {
		const { map, label } = stationMap();
		expect(deleteCell(map, 0, 0)).toBe(true);
		expect(map.getTrackAt(0, 0)).toBeNull();
		expect(trackAt(map, 1, 0).getText()).toBe(label);
	});

	it("keeps the name when a concourse goes, and drops it with the last part", () => {
		const { map, label } = stationMap();
		expect(deleteCell(map, 1, 1)).toBe(true);
		expect(trackAt(map, 1, 0).getText()).toBe(label);
		for (const x of [0, 1, 2]) deleteCell(map, x, 0);
		expect(map.getTextList()).toEqual([label]);
		deleteCell(map, 3, 0);
		expect(map.getTextList()).toEqual([]);
	});

	it("takes a named location along with the track it sits on", () => {
		const map = newMap();
		map.addTrack(straight(), 0, 0);
		map.createAddNamedLocation(0, 0);
		expect(deleteCell(map, 0, 0)).toBe(true);
		expect(map.hasElementAt(0, 0)).toBe(false);
		expect(map.getNamedLocationList()).toEqual([]);
	});

	it("says when there was nothing to delete", () => {
		expect(deleteCell(newMap(), 0, 0)).toBe(false);
	});
});

describe("deleteArea", () => {
	it("deletes everything inside, edges included, and nothing outside", () => {
		const map = newMap();
		for (let x = 0; x < 5; x++) map.addTrack(straight(), x, 0);
		map.createAddNamedLocation(2, 0);
		map.createAddNamedLocation(2, 1);
		map.createAddConcourse(3, 1);
		map.createAddParapet(ParapetType.PARAPET1, 1, 1);
		map.createAddParapet(ParapetType.PARAPET1, 0, 1);

		deleteArea(map, areaBetween(1, 0, 3, 1));

		expect(map.getTotalTrack()).toBe(2);
		expect(map.hasTrackAt(0, 0)).toBe(true);
		expect(map.hasTrackAt(4, 0)).toBe(true);
		expect(map.getNamedLocationList()).toEqual([]);
		expect(map.getConcourseList()).toEqual([]);
		expect(map.getParapetList()).toHaveLength(1);
	});

	it("keeps a station's name while part of it is left, even with the label inside", () => {
		const { map, label } = stationMap();
		deleteArea(map, areaBetween(0, 0, 2, 3));
		expect(trackAt(map, 3, 0).getText()).toBe(label);
		expect(map.getTextList()).toEqual([label]);
	});

	it("keeps the name when only the concourse goes", () => {
		const { map, label } = stationMap();
		deleteArea(map, areaBetween(1, 1, 1, 1));
		expect(map.getConcourseList()).toEqual([]);
		expect(trackAt(map, 0, 0).getText()).toBe(label);
	});

	it("deletes the label with the last part of the station, wherever it lies", () => {
		const { map } = stationMap();
		deleteArea(map, areaBetween(0, 0, 3, 1));
		expect(map.getTextList()).toEqual([]);
	});

	it("deletes the label with the last part when the parts go one area at a time", () => {
		const { map } = stationMap();
		deleteArea(map, areaBetween(0, 0, 1, 1));
		expect(map.getTextList()).toHaveLength(1);
		deleteArea(map, areaBetween(2, 0, 3, 0));
		expect(map.getTextList()).toEqual([]);
	});

	it("deletes the name of a bridge, which needs no platform", () => {
		const map = newMap();
		map.addTrack(
			createTrackData("bridgeUnderpass", BridgeUnderpassType.BRIDGE1),
			0,
			0,
		);
		const label = map.createAddText(5, 5, "Footbridge", FONT);
		map.linkLocalText(0, 0, label);
		deleteArea(map, areaBetween(0, 0, 0, 0));
		expect(map.getTextList()).toEqual([]);
	});

	it("deletes a free label by the cell it is drawn in", () => {
		const map = newMap();
		map.createAddText(2.4, 1.4, "in", FONT);
		const outside = map.createAddText(2.6, 1, "out", FONT);
		deleteArea(map, areaBetween(0, 0, 2, 1));
		expect(map.getTextList()).toEqual([outside]);
	});

	it("unpairs a portal whose partner is outside", () => {
		const map = linkedLine();
		const portal = defined(map.getTracksOfKind("linked")[0]);
		const partner = defined(portal.getOtherLinkedTrack());
		const [x, y] = [portal.getLocationX(), portal.getLocationY()];
		deleteArea(map, areaBetween(x, y, x, y));
		expect(partner.isLinked()).toBe(false);
		expect(map.getTracksOfKind("linked")).toEqual([partner]);
	});

	it("checks directions once, not once for each piece", () => {
		const map = newMap();
		for (let x = 0; x < 50; x++) map.addTrack(straight(), x, 0);
		const forEachTrack = vi.spyOn(map, "forEachTrack");
		deleteArea(map, areaBetween(0, 0, 40, 0));
		expect(forEachTrack.mock.calls.length).toBeLessThan(10);
	});

	it("undo restores the map exactly, and redo deletes it again", () => {
		const { map } = stationMap();
		map.createAddText(1, 1, "free", FONT);
		map.createAddText(9, 9, "far", FONT);
		map.createAddParapet(ParapetType.PARAPET1, 2, 1);
		map.addTrack(straight(), 4, 0);
		map.createAddNamedLocation(4, 0);
		map.addTrack(createTrackData("exit", ExitType.EXITLEFT), -1, 0);
		map.addTrack(createTrackData("exit", ExitType.EXITRIGHT), 5, 0);
		setPreferredDirectionsAlongPath(
			map,
			trackAt(map, -1, 0),
			trackAt(map, 5, 0),
		);
		expect(trackAt(map, 0, 0).getPreferredDirections()).toHaveLength(1);
		const before = serializeMap(map);

		beginRecording();
		deleteArea(map, areaBetween(1, 0, 4, 3));
		const entries = endRecording();
		const after = serializeMap(map);
		expect(trackAt(map, 0, 0).getPreferredDirections()).toEqual([]);

		undoEntries(map, entries);
		expect(serializeMap(map)).toEqual(before);
		redoEntries(map, entries);
		expect(serializeMap(map)).toEqual(after);
	});

	it("undo restores a pair of portals", () => {
		const map = linkedLine();
		const before = serializeMap(map);
		const portal = defined(map.getTracksOfKind("linked")[0]);
		beginRecording();
		deleteArea(map, areaBetween(-50, -50, portal.getLocationX(), 50));
		const entries = endRecording();
		expect(entries).not.toEqual([]);
		undoEntries(map, entries);
		expect(serializeMap(map)).toEqual(before);
	});

	it("records nothing for an empty area", () => {
		const { map } = stationMap();
		beginRecording();
		deleteArea(map, areaBetween(20, 20, 1000020, 1000020));
		expect(endRecording()).toEqual([]);
	});
});

describe("setAreaValues", () => {
	function crossoverMap() {
		const map = newMap();
		map.addTrack(straight(), 0, 0);
		map.addTrack(createTrackData("crossover", CrossoverType.CROSSOVER1), 1, 0);
		map.addTrack(straight(), 2, 0);
		return map;
	}
	const area = areaBetween(0, 0, 1, 0);

	it("gives every track in the area the values, on both rails", () => {
		const map = crossoverMap();
		setAreaValues(map, area, { speed: 60, length: 250 });
		expect(trackAt(map, 0, 0).mainSpeedLengthToString()).toBe("60,250");
		expect(trackAt(map, 1, 0).mainSpeedLengthToString()).toBe("60,250");
		expect(trackAt(map, 1, 0).secondarySpeedLengthToString()).toBe("60,250");
		expect(trackAt(map, 2, 0).mainSpeedLengthToString()).toBe("200,100");
	});

	it("does not invent a second rail", () => {
		const map = crossoverMap();
		setAreaValues(map, area, { speed: 60, length: 250 });
		expect(trackAt(map, 0, 0).secondarySpeedLengthToString()).toBe("-1,-1");
	});

	it.each([
		[{ speed: 60, length: null }, "60,100"],
		[{ speed: null, length: 250 }, "200,250"],
		[{ speed: null, length: null }, "200,100"],
	])("leaves what is blank in %o", (values, expected) => {
		const map = crossoverMap();
		setAreaValues(map, area, values);
		expect(trackAt(map, 1, 0).mainSpeedLengthToString()).toBe(expected);
		expect(trackAt(map, 1, 0).secondarySpeedLengthToString()).toBe(expected);
	});
});

describe("allowBothDirections", () => {
	it("directs a line both ways, exits and portals included, and undoes to nothing", () => {
		const map = linkedLine();
		const before = serializeMap(map);
		const everywhere = areaBetween(0, 0, 100, 100);
		beginRecording();
		allowBothDirections(map, everywhere);
		const entries = endRecording();
		const after = serializeMap(map);
		map.forEachTrack((track) => expect(track.isBidirectional()).toBe(true));
		expect(map.isRailwayComplete()).toBe(true);

		undoEntries(map, entries);
		expect(serializeMap(map)).toEqual(before);
		redoEntries(map, entries);
		expect(serializeMap(map)).toEqual(after);

		beginRecording();
		allowBothDirections(map, everywhere);
		expect(endRecording()).toEqual([]);
	});

	it("directs both ends of a portal when only one lies in the area", () => {
		const map = linkedLine();
		const portal = defined(map.getTracksOfKind("linked")[0]);
		const [x, y] = [portal.getLocationX(), portal.getLocationY()];
		allowBothDirections(map, areaBetween(x, y, x, y));
		expect(portal.isBidirectional()).toBe(true);
		expect(portal.getOtherLinkedTrack()?.isBidirectional()).toBe(true);
		expect(collectPreferredDirectionIssues(map)).toEqual([]);
	});

	it("leaves no broken route between one-way tracks that meet head on", () => {
		const map = newMap();
		map.addTrack(createTrackData("directed", DirectedType.DIRECTEDRIGHT), 0, 0);
		map.addTrack(createTrackData("directed", DirectedType.DIRECTEDLEFT), 1, 0);
		allowBothDirections(map, areaBetween(0, 0, 1, 0));
		expect(collectPreferredDirectionIssues(map)).toEqual([]);
	});

	it("covers every route of a crossover and of a switch", () => {
		const map = newMap();
		map.addTrack(createTrackData("crossover", CrossoverType.CROSSOVER1), 0, 0);
		map.addTrack(createTrackData("switch", SwitchType.SWITCHTIGHT1), 5, 0);
		for (const x of [0, 5]) {
			for (const dx of [-1, 1]) map.addTrack(straight(), x + dx, 0);
			for (const y of [-1, 1]) {
				map.addTrack(createTrackData("straight", StraightType.STRAIGHTV), x, y);
			}
		}
		allowBothDirections(map, areaBetween(0, 0, 5, 0));
		for (const x of [0, 5]) {
			expect(trackAt(map, x, 0).getPreferredDirections()).toHaveLength(4);
			expect(trackAt(map, x, 0).isBidirectional()).toBe(true);
		}
	});

	it("leaves one-way track one-way, and track outside alone", () => {
		const map = newMap();
		map.addTrack(straight(), -1, 0);
		map.addTrack(straight(), 0, 0);
		map.addTrack(createTrackData("directed", DirectedType.DIRECTEDRIGHT), 1, 0);
		map.addTrack(straight(), 2, 0);
		allowBothDirections(map, areaBetween(0, 0, 1, 0));
		expect(trackAt(map, 0, 0).isBidirectional()).toBe(true);
		expect(trackAt(map, 1, 0).getPreferredDirections()).toEqual([
			{ entry: 3, exit: 5 },
		]);
		expect(trackAt(map, 2, 0).hasPreferredDirection()).toBe(false);
	});
});
