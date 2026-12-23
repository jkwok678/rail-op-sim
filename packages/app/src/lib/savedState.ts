import {
	type EngineSnapshot,
	parseEngineSnapshot,
	parseSerializedMap,
	parseTimetable,
	type SerializedMap,
	type Timetable,
} from "@rail-op-sim/shared";
import { z } from "zod";
import type { DocumentFileFormat } from "#/lib/documentFile";
import type { AppMode } from "#/store/mode-store";

/** why: storage is read back by builds newer than the one that wrote it, so everything from there is parsed here. */

export interface SavedDocuments {
	map: SerializedMap;
	timetable: Timetable;
	saveFormat: DocumentFileFormat;
}

/** why: where the user was, which can change while the documents stand still. */
export interface SavedPlace {
	/** why: resume returns to the mode the user left. */
	mode: AppMode;
	/** why: the operate session as it stood, or null when none was open. */
	operate: EngineSnapshot | null;
}

export interface SavedState extends SavedPlace {
	documents: SavedDocuments;
}

const documentFields = {
	saveFormat: z.enum(["json", "yaml"]),
	map: z.unknown(),
	timetable: z.unknown(),
};

const placeFields = {
	mode: z.enum(["railway", "timetable", "operate"]),
	operate: z.unknown(),
};

/** why: the map, timetable and snapshot have their own parsers with readable errors; this checks only what wraps them. */
const envelope = z.object({ ...documentFields, ...placeFields });

/** why: a snapshot that no longer parses costs only the session, not the railway and timetable. */
function readOperate(value: unknown): EngineSnapshot | null {
	if (value === null || value === undefined) return null;
	try {
		return parseEngineSnapshot(value);
	} catch (err) {
		console.warn("savedState: dropping an unusable operate session", err);
		return null;
	}
}

function readParts(parts: z.infer<typeof envelope>): SavedState {
	return {
		documents: {
			map: parseSerializedMap(parts.map),
			timetable: parseTimetable(parts.timetable),
			saveFormat: parts.saveFormat,
		},
		mode: parts.mode,
		operate: readOperate(parts.operate),
	};
}

export function parseSavedState(value: unknown): SavedState {
	return readParts(envelope.parse(value));
}

/** why: `parseSavedState` drops a session it cannot read, so only what was stored says there was one. */
export const storedSession = (value: unknown): boolean =>
	(envelope.parse(value).operate ?? null) !== null;

/** why: version 1 predates resume, so it reopens in railway mode with no session. */
const legacyRecord = z.object({
	name: z.string(),
	createdAt: z.number(),
	updatedAt: z.number(),
	state: z.union([
		z
			.object({ version: z.literal(1), ...documentFields })
			.transform((s) => ({ ...s, mode: "railway" as const, operate: null })),
		z.object({ version: z.literal(2), ...documentFields, ...placeFields }),
	]),
});

export interface LegacySession {
	name: string;
	createdAt: number;
	updatedAt: number;
	state: SavedState;
}

/** why: older builds kept the whole save in one record. Null when it is not usable, as they would have dropped it too. */
export function readLegacySession(value: unknown): LegacySession | null {
	try {
		const { state, ...details } = legacyRecord.parse(value);
		return { ...details, state: readParts(state) };
	} catch (err) {
		console.warn("savedState: dropping an unusable older autosave", err);
		return null;
	}
}
