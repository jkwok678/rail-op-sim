import {
	type EngineSnapshot,
	parseEngineSnapshot,
	parseSerializedMap,
	parseTimetable,
} from "@rail-op-sim/shared";
import { z } from "zod";
import { PlacementController } from "#/editor/PlacementController";
import {
	AUTOSAVE_SESSION_ID,
	deleteSession,
	loadSession,
	SESSION_STATE_VERSION,
	type SessionState,
	saveSession,
} from "#/lib/db";
import { debugLog } from "#/lib/debugLogger";
import { useEditorStore } from "#/store/editor-store";
import { type AppMode, useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { useTimetableStore } from "#/store/timetable-store";

/**
 * why: a refresh must not wipe the session. The railway is applied before the
 * timetable, which is validated against the map.
 */

const AUTOSAVE_NAME = "Autosave";

const documents = {
	saveFormat: z.enum(["json", "yaml"]),
	map: z.unknown(),
	timetable: z.unknown(),
};

/**
 * why: the map, timetable and snapshot have their own parsers with readable
 * errors; this checks only what wraps them. Version 1 predates resume, so it
 * reopens in railway mode with no session.
 */
const sessionEnvelope = z.union([
	z
		.object({ version: z.literal(1), ...documents })
		.transform((s) => ({ ...s, mode: "railway" as const, operate: null })),
	z.object({
		version: z.literal(SESSION_STATE_VERSION),
		...documents,
		mode: z.enum(["railway", "timetable", "operate"]),
		operate: z.unknown(),
	}),
]);

/** why: what the welcome screen offers to resume once the documents are back in the editor. */
export interface RestoredSession {
	mode: AppMode;
	operate: EngineSnapshot | null;
	savedAt: number;
}

/** why: a session that failed has nothing worth resuming, and resuming it would fail again. */
function capturedOperate(mode: AppMode): EngineSnapshot | null {
	if (mode !== "operate") return null;
	const { status, snapshot } = useOperateStore.getState();
	return status === "error" ? null : snapshot;
}

/** why: a snapshot that no longer parses costs only the session, not the railway and timetable. */
function readOperate(value: unknown): EngineSnapshot | null {
	if (value === null || value === undefined) return null;
	try {
		return parseEngineSnapshot(value);
	} catch (err) {
		console.warn("sessionActions: dropping an unusable operate session", err);
		return null;
	}
}

export function captureSession(): SessionState | null {
	const controller = PlacementController.instance;
	if (!controller) return null;
	const { mode } = useModeStore.getState();
	return {
		version: SESSION_STATE_VERSION,
		map: controller.serialize(),
		timetable: useTimetableStore.getState().timetable,
		saveFormat: useEditorStore.getState().saveFormat,
		mode,
		operate: capturedOperate(mode),
	};
}

/**
 * why: validated before anything is applied, so a bad record leaves the
 * editor as it was. The mode and session are returned, not entered: the user
 * chooses to resume them.
 */
export function applySession(
	state: unknown,
	savedAt = Date.now(),
): RestoredSession | null {
	const controller = PlacementController.instance;
	if (!controller) return null;
	try {
		const s = sessionEnvelope.parse(state);
		const map = parseSerializedMap(s.map);
		const timetable = parseTimetable(s.timetable);
		const operate = readOperate(s.operate);

		controller.loadFromData(map);
		useTimetableStore.getState().replaceTimetable(timetable, controller.map);
		useEditorStore.getState().setSaveFormat(s.saveFormat);
		return { mode: s.mode, operate, savedAt };
	} catch (err) {
		console.warn("sessionActions: ignoring an unusable session", err);
		return null;
	}
}

/** why: resolves true only when a write happened. False means nothing to capture yet, or no storage. */
export async function autosaveNow(): Promise<boolean> {
	const state = captureSession();
	if (!state) return false;
	const now = Date.now();
	const written = await saveSession({
		id: AUTOSAVE_SESSION_ID,
		name: AUTOSAVE_NAME,
		description: "",
		createdAt: now,
		updatedAt: now,
		state,
	});
	if (written) debugLog("saveload", "autosaved session");
	return written;
}

/**
 * why: a record that cannot be applied is deleted so it cannot trip every
 * later boot. `shouldApply` runs after the read: work done while it was in
 * flight is newer and must not be overwritten.
 */
export async function restoreAutosave(
	shouldApply: () => boolean = () => true,
): Promise<RestoredSession | null> {
	try {
		const record = await loadSession(AUTOSAVE_SESSION_ID);
		if (!record) return null;
		if (!shouldApply()) {
			debugLog("saveload", "skipped the autosave: the session changed first");
			return null;
		}
		const restored = applySession(record.state, record.updatedAt);
		if (restored) {
			debugLog("saveload", "restored autosaved session");
			return restored;
		}
		await deleteSession(AUTOSAVE_SESSION_ID);
		return null;
	} catch (err) {
		console.warn("sessionActions: could not restore the autosave", err);
		try {
			await deleteSession(AUTOSAVE_SESSION_ID);
		} catch {
			// why: storage is unusable; boot carries on with an empty railway.
		}
		return null;
	}
}
