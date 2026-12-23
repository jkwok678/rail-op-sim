import { describe, expect, it } from "vitest";
import { CurvedType, SwitchType } from "../enums";
import { Track } from "../track/track";
import { getTrackColorState } from "../track/track-color";
import { createTrackData } from "../track/track-factory";

const curve = () =>
	new Track({ kind: "curved", subtype: CurvedType.CURVE1 }, 0, 0);
const points = () =>
	new Track(createTrackData("switch", SwitchType.SWITCH1), 0, 0);

describe("getTrackColorState", () => {
	it.each([
		["a single path", curve],
		["two paths", points],
	])("is default for a new track with %s", (_, create) => {
		expect(getTrackColorState(create())).toBe("default");
	});

	it("tells a changed speed from a changed length", () => {
		const faster = curve();
		faster.setTrackMainSpeed(120);
		expect(getTrackColorState(faster)).toBe("speed");

		const longer = curve();
		longer.setTrackMainLength(250);
		expect(getTrackColorState(longer)).toBe("length");

		longer.setTrackMainSpeed(120);
		expect(getTrackColorState(longer)).toBe("both");
	});

	it("counts the secondary path of points", () => {
		const slower = points();
		slower.setTrackSecondarySpeed(40);
		expect(getTrackColorState(slower)).toBe("speed");

		const longer = points();
		longer.setTrackSecondaryLength(250);
		expect(getTrackColorState(longer)).toBe("length");

		longer.setTrackMainSpeed(120);
		expect(getTrackColorState(longer)).toBe("both");
	});

	it("is default again once the defaults are restored", () => {
		const track = points();
		track.setTrackMainSpeed(120);
		track.setTrackMainLength(250);
		track.setTrackSecondarySpeed(40);
		track.setTrackSecondaryLength(250);
		track.restoreDefaults();
		expect(getTrackColorState(track)).toBe("default");
		expect(track.getTrackSecondarySpeed()).toBe(200);
		expect(track.getTrackSecondaryLength()).toBe(100);
	});
});
