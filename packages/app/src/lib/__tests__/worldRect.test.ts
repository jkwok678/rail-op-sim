import {
	Concourse,
	NamedLocation,
	Parapet,
	ParapetType,
	Map as RailMap,
	Text,
} from "@rail-op-sim/shared";
import { describe, expect, it } from "vitest";
import { addLine } from "#/editor/tools/__tests__/toolHarness";
import { railwayRect } from "#/lib/worldRect";

const font = { family: "sans-serif", pointSize: 12 };

describe("railwayRect", () => {
	it("is null for an empty map", () => {
		expect(railwayRect(new RailMap())).toBeNull();
	});

	it("covers the outer edges of the track, wherever it lies", () => {
		const map = new RailMap();
		addLine(map, 101, 103);
		expect(railwayRect(map)).toEqual({
			left: 3184,
			top: -16,
			right: 3344,
			bottom: 16,
		});
	});

	it.each<[string, (map: RailMap) => void]>([
		["named location", (map) => map.addNamedLocation(new NamedLocation(5, 2))],
		["concourse", (map) => map.addConcourse(new Concourse(5, 2))],
		[
			"parapet",
			(map) => map.addParapet(new Parapet(ParapetType.PARAPET1, 5, 2)),
		],
		["label", (map) => map.addText(new Text(5, 2, "Depot", font))],
	])("covers a map with only a %s", (_name, add) => {
		const map = new RailMap();
		add(map);
		expect(railwayRect(map)).toEqual({
			left: 144,
			top: -80,
			right: 176,
			bottom: -48,
		});
	});

	it("reaches from the track to a label outside it", () => {
		const map = new RailMap();
		addLine(map, 1, 3);
		map.addText(new Text(-4, 6, "North", font));
		expect(railwayRect(map)).toEqual({
			left: -144,
			top: -208,
			right: 144,
			bottom: 16,
		});
	});
});
