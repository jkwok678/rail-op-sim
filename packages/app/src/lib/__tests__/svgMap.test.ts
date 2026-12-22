import {
	BridgeUnderpassType,
	BufferType,
	CrossoverType,
	CurvedType,
	DirectedType,
	ExitType,
	FlyoverType,
	LinkedType,
	ParapetType,
	SignalAspect,
	SignalType,
	StraightType,
	SwitchType,
} from "@rail-op-sim/shared";
import { describe, expect, it } from "vitest";
import { art } from "#/assets/art";
import {
	ASPECT_SVG_MAP,
	loadRawSvg,
	SHUNT_SVG_MAP,
	SVG_MAP,
	trackArtFile,
} from "../svgMap";
import { defined } from "./test-helpers";

const ALL_TRACK_SUBTYPES: string[] = [
	...Object.values(StraightType),
	...Object.values(DirectedType),
	...Object.values(CurvedType),
	...Object.values(LinkedType),
	...Object.values(ExitType),
	...Object.values(BufferType),
	...Object.values(SignalType),
	...Object.values(BridgeUnderpassType),
	...Object.values(SwitchType),
	...Object.values(CrossoverType),
	...Object.values(FlyoverType),
];

/** Element keys that must exist in SVG_MAP (including Set/Unset variants). */
const ELEMENT_KEYS = [
	// Named Location
	"NAMEDLOCATION_SET",
	"NAMEDLOCATION_UNSET",
	// Concourse
	"CONCOURSE_SET",
	"CONCOURSE_UNSET",
	// Parapet (28 types)
	...Object.values(ParapetType),
	// Platform (4 sides × 2 variants each)
	"PLATFORM_LEFT_SET",
	"PLATFORM_LEFT_UNSET",
	"PLATFORM_RIGHT_SET",
	"PLATFORM_RIGHT_UNSET",
	"PLATFORM_UP_SET",
	"PLATFORM_UP_UNSET",
	"PLATFORM_DOWN_SET",
	"PLATFORM_DOWN_UNSET",
	// Linked Unset
	"LINKLEFT_UNSET",
	"LINKRIGHT_UNSET",
	"LINKDOWN_UNSET",
	"LINKUP_UNSET",
	"LINKLEFTUP_UNSET",
	"LINKRIGHTUP_UNSET",
	"LINKLEFTDOWN_UNSET",
	"LINKRIGHTDOWN_UNSET",
	// Bridge / Underpass Unset
	"BRIDGE1_UNSET",
	"BRIDGE2_UNSET",
	"UNDERPASS1_UNSET",
	"UNDERPASS2_UNSET",
	// Level Crossing
	"LEVELCROSSING",
	"LEVELCROSSING_H",
	"LEVELCROSSING_V",
	// Text sentinel
	"TEXT_ENTRY",
];

describe("SVG_MAP completeness", () => {
	it("maps every track subtype to a filename", () => {
		const missing = ALL_TRACK_SUBTYPES.filter((s) => !SVG_MAP[s]);
		expect(missing).toEqual([]);
	});

	it("points every track mapping at bundled art", () => {
		const broken = ALL_TRACK_SUBTYPES.map((s) => SVG_MAP[s]).filter(
			(file) => file && !art.has(file),
		);
		expect(broken).toEqual([]);
	});

	it("has no duplicate filenames across distinct track subtypes", () => {
		// A duplicate almost always means a copy-paste error in the map.
		const seen = new Map<string, string>();
		const dupes: string[] = [];
		for (const subtype of ALL_TRACK_SUBTYPES) {
			const file = defined(SVG_MAP[subtype], subtype);
			const prev = seen.get(file);
			if (prev) dupes.push(`${file} (${prev} & ${subtype})`);
			else seen.set(file, subtype);
		}
		expect(dupes).toEqual([]);
	});

	it("maps every element key to a filename", () => {
		const missing = ELEMENT_KEYS.filter((k) => !SVG_MAP[k]);
		expect(missing).toEqual([]);
	});

	it("points every element mapping at bundled art", () => {
		const broken = ELEMENT_KEYS.map((k) => SVG_MAP[k]).filter(
			(file) => file && !art.has(file),
		);
		expect(broken).toEqual([]);
	});
});

describe("shunt and aspect art", () => {
	it("is all bundled", () => {
		const files = [
			...Object.values(SHUNT_SVG_MAP),
			...Object.values(ASPECT_SVG_MAP),
		];
		expect(files.filter((file) => !art.has(file))).toEqual([]);
	});
});

describe("trackArtFile", () => {
	it("picks the ground signal only for the shunt aspect", () => {
		expect(trackArtFile("SIGNALLEFT")).toBe("signalLeft.svg");
		expect(trackArtFile("SIGNALLEFT", SignalAspect.FOUR_ASPECT)).toBe(
			"signalLeft.svg",
		);
		expect(trackArtFile("SIGNALLEFT", SignalAspect.SHUNT)).toBe(
			"shuntLeftRed.svg",
		);
	});

	it("is null for a subtype with no art", () => {
		expect(trackArtFile("NOPE")).toBeNull();
	});
});

describe("loadRawSvg", () => {
	it("reads the subtype's markup", async () => {
		expect(await loadRawSvg("STRAIGHTH")).toContain("<svg");
	});

	it("rejects a subtype with no art", async () => {
		await expect(loadRawSvg("NOPE")).rejects.toThrow("NOPE");
	});
});
