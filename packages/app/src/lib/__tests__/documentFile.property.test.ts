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
	it("load a saved railway unchanged", async () => {
		await fc.assert(
			fc.asyncProperty(serializedMapArb, async (candidate) => {
				const saved = serializeMap(loadMap(candidate));
				expect(
					await parseMapText(await encodeMap(saved, format), format),
				).toEqual(saved);
			}),
			{ numRuns: runs },
		);
	});

	it("write the same text when a loaded railway is saved again", async () => {
		await fc.assert(
			fc.asyncProperty(serializedMapArb, async (candidate) => {
				const text = await encodeMap(serializeMap(loadMap(candidate)), format);
				expect(await encodeMap(await parseMapText(text, format), format)).toBe(
					text,
				);
			}),
			{ numRuns: runs },
		);
	});

	it("load a saved timetable unchanged", async () => {
		await fc.assert(
			fc.asyncProperty(timetableArb, async (timetable) => {
				const text = await encodeTimetable(timetable, format);
				expect(await parseTimetableText(text, format)).toEqual(timetable);
			}),
			{ numRuns: runs },
		);
	});

	it("write the same text when a loaded timetable is saved again", async () => {
		await fc.assert(
			fc.asyncProperty(timetableArb, async (timetable) => {
				// why: loading puts keys in the schema's order, so the text settles from the first load, not the first save.
				const loaded = await parseTimetableText(
					await encodeTimetable(timetable, format),
					format,
				);
				const text = await encodeTimetable(loaded, format);
				expect(
					await encodeTimetable(await parseTimetableText(text, format), format),
				).toBe(text);
			}),
			{ numRuns: runs },
		);
	});
});
