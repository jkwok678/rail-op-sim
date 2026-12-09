import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { Concourse, Parapet } from "../../element";
import { Map_ } from "../../map/map";
import { parseSerializedMap } from "../../map/map-schema";
import { deserializeMap, serializeMap } from "../../map/map-serialization";
import { parseTimetable } from "../../timetable/timetable-schema";
import { validateTimetable } from "../../timetable/validate";
import {
	convertRailosRailway,
	convertRailosTimetable,
	InvalidRailosFileError,
	type RailosRailwayResult,
	type RailosTimetableResult,
} from "..";
import { pieceOf } from "../pieces";
import { railosCell } from "../railway";
import { CONVERT_BUDGET_MS, fuzzParams } from "./fuzz-config";
import {
	arbLatin1Junk,
	arbLiveTtbEntry,
	arbRly,
	arbRlyParts,
	arbTtb,
	arbTtbMutated,
	mutateLines,
	type RlyParts,
} from "./railos-arbitraries";
import { buildRly } from "./railos-builders";

/** why: C1 and C5 in one place: a conversion returns or throws InvalidRailosFileError, and does it inside the budget. */
function convertOrRefuse<T>(convert: () => T): T | null {
	const started = Date.now();
	try {
		return convert();
	} catch (error) {
		expect(error).toBeInstanceOf(InvalidRailosFileError);
		return null;
	} finally {
		expect(Date.now() - started).toBeLessThan(CONVERT_BUDGET_MS);
	}
}

/** why: C2, the converted railway is what the editor's own loader accepts, and it survives a save and reload. */
function expectLoadableRailway({ map }: RailosRailwayResult): void {
	const saved = serializeMap(map);
	const parsed = parseSerializedMap(JSON.parse(JSON.stringify(saved)));
	const reloaded = new Map_();
	deserializeMap(parsed, reloaded);
	expect(JSON.stringify(serializeMap(reloaded))).toBe(JSON.stringify(saved));
}

/** why: C3, the converted timetable passes the same gate as an opened file; validation issues are allowed, a throw is not. */
function expectLoadableTimetable({ timetable }: RailosTimetableResult): void {
	const parsed = parseTimetable(JSON.parse(JSON.stringify(timetable)));
	expect(parsed).toEqual(JSON.parse(JSON.stringify(timetable)));
	expect(() => validateTimetable(parsed)).not.toThrow();
	const refs = timetable.services.map((s) => s.ref);
	expect(new Set(refs).size).toBe(refs.length);
}

const mentions = (warnings: string[], h: number, v: number) =>
	warnings.some((w) => w.startsWith(`RailOS (${h}, ${v})`));

/** why: no silent drops, every element of the file is either in the map or named by a warning. */
function expectEveryElementAccounted(
	parts: RlyParts,
	{ map, warnings }: RailosRailwayResult,
): void {
	for (const el of parts.active) {
		const { gx, gy } = railosCell(el.h, el.v);
		if (map.getTrackAt(gx, gy) || mentions(warnings, el.h, el.v)) continue;
		expect.fail(`active piece ${el.tag} at (${el.h}, ${el.v}) vanished`);
	}
	for (const el of parts.inactive) {
		const { gx, gy } = railosCell(el.h, el.v);
		const track = map.getTrackAt(gx, gy);
		const at = map.getElementAt(gx, gy);
		const piece = pieceOf(el.tag);
		const present =
			(piece === "platform" && track?.hasPlatform()) ||
			(piece === "concourse" && at instanceof Concourse) ||
			(piece === "parapet" && at instanceof Parapet) ||
			(piece === "named" && map.getNamedLocationAt(gx, gy) !== null) ||
			(piece === "levelCrossing" && track?.hasLevelCrossing());
		if (present || mentions(warnings, el.h, el.v)) continue;
		expect.fail(`inactive piece ${el.tag} at (${el.h}, ${el.v}) vanished`);
	}
}

describe("convertRailosRailway fuzzing", () => {
	it("C1/C2/C5: a well-formed file with any content converts to a loadable railway or is refused", () => {
		fc.assert(
			fc.property(arbRlyParts, (parts) => {
				const result = convertOrRefuse(() =>
					convertRailosRailway(buildRly(parts)),
				);
				if (!result) return;
				expectLoadableRailway(result);
				expectEveryElementAccounted(parts, result);
			}),
			fuzzParams(),
		);
	});

	it("C1/C2/C5: a file with damaged lines converts to a loadable railway or is refused", () => {
		fc.assert(
			fc.property(mutateLines(arbRly), (text) => {
				const result = convertOrRefuse(() => convertRailosRailway(text));
				if (result) expectLoadableRailway(result);
			}),
			fuzzParams(),
		);
	});

	it("C1/C5: random Latin-1 text is refused cleanly", () => {
		fc.assert(
			fc.property(arbLatin1Junk, (text) => {
				convertOrRefuse(() => convertRailosRailway(text));
			}),
			fuzzParams(0.2),
		);
	});
});

describe("convertRailosTimetable fuzzing", () => {
	it("C1/C3/C5: generated and damaged timetables convert to loadable timetables or are refused", () => {
		fc.assert(
			fc.property(fc.oneof(arbTtb, arbTtbMutated, arbLatin1Junk), (text) => {
				const result = convertOrRefuse(() => convertRailosTimetable(text));
				if (result) expectLoadableTimetable(result);
			}),
			fuzzParams(),
		);
	});

	it("C4: one broken entry is skipped with a warning and every other service still converts", () => {
		const entries = fc
			.array(arbLiveTtbEntry, { minLength: 1, maxLength: 6 })
			.map((list) =>
				list.map(
					(e, i) =>
						`R${i}${e.slice(e.indexOf(";") === -1 ? e.length : e.indexOf(";"))}`,
				),
			);
		fc.assert(
			fc.property(entries, fc.nat(), (list, pick) => {
				const i = pick % list.length;
				const file = (es: string[]) =>
					["RailOS timetable", "06:00", ...es, ""].join("\0");
				const before = convertRailosTimetable(file(list));
				const broken = list.map((e, k) =>
					k === i ? `R${i};Broken,nonsense` : e,
				);
				const after = convertRailosTimetable(file(broken));
				expect(after.timetable.services).toEqual(
					before.timetable.services.filter((s) => s.ref !== `R${i}`),
				);
				expect(after.warnings.some((w) => w.includes(`"R${i};Broken`))).toBe(
					true,
				);
			}),
			fuzzParams(0.5),
		);
	});
});
