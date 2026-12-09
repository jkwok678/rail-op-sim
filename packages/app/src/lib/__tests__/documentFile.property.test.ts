import { serializeMap } from "@rail-op-sim/shared";
import {
	loadMap,
	numRuns,
	serializedMapArb,
	timetableArb,
} from "@rail-op-sim/shared/testing";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { DocumentFileFormat } from "#/lib/documentFile";
import { encodeMap, parseMapText } from "#/lib/mapFile";
import { encodeTimetable, parseTimetableText } from "#/lib/timetableFile";

const runs = numRuns(100);
const FORMATS: DocumentFileFormat[] = ["json", "yaml"];

describe.each(FORMATS)("%s files", (format) => {
	it("load a saved railway unchanged", () => {
		fc.assert(
			fc.property(serializedMapArb, (candidate) => {
				const saved = serializeMap(loadMap(candidate));
				expect(parseMapText(encodeMap(saved, format), format)).toEqual(saved);
			}),
			{ numRuns: runs },
		);
	});

	it("write the same text when a loaded railway is saved again", () => {
		fc.assert(
			fc.property(serializedMapArb, (candidate) => {
				const text = encodeMap(serializeMap(loadMap(candidate)), format);
				expect(encodeMap(parseMapText(text, format), format)).toBe(text);
			}),
			{ numRuns: runs },
		);
	});

	it("load a saved timetable unchanged", () => {
		fc.assert(
			fc.property(timetableArb, (timetable) => {
				const text = encodeTimetable(timetable, format);
				expect(parseTimetableText(text, format)).toEqual(timetable);
			}),
			{ numRuns: runs },
		);
	});

	it("write the same text when a loaded timetable is saved again", () => {
		fc.assert(
			fc.property(timetableArb, (timetable) => {
				// why: loading puts keys in the schema's order, so the text settles from the first load, not the first save.
				const loaded = parseTimetableText(
					encodeTimetable(timetable, format),
					format,
				);
				const text = encodeTimetable(loaded, format);
				expect(encodeTimetable(parseTimetableText(text, format), format)).toBe(
					text,
				);
			}),
			{ numRuns: runs },
		);
	});
});
