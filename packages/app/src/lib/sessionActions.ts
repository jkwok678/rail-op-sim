import { parseSerializedMap, parseTimetable } from "@rail-op-sim/shared";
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
import { useTimetableStore } from "#/store/timetable-store";

/**
 * why: a refresh must not wipe the session. The railway is applied before the
 * timetable, which is validated against the map.
 */

const AUTOSAVE_NAME = "Autosave";

/** why: the map and timetable have their own parsers with readable errors; this checks only what wraps them. */
const sessionEnvelope = z.object({
	version: z.literal(SESSION_STATE_VERSION),
	saveFormat: z.enum(["json", "yaml"]),
	map: z.unknown(),
	timetable: z.unknown(),
});

export function captureSession(): SessionState | null {
	const controller = PlacementController.instance;
	if (!controller) return null;
	return {
		version: SESSION_STATE_VERSION,
		map: controller.serialize(),
		timetable: useTimetableStore.getState().timetable,
		saveFormat: useEditorStore.getState().saveFormat,
	};
}

/** why: validated before anything is applied, so a bad record leaves the editor as it was. */
export function applySession(state: unknown): boolean {
	const controller = PlacementController.instance;
	if (!controller) return false;
	try {
		const s = sessionEnvelope.parse(state);
		const map = parseSerializedMap(s.map);
		const timetable = parseTimetable(s.timetable);

		controller.loadFromData(map);
		useTimetableStore.getState().replaceTimetable(timetable, controller.map);
		useEditorStore.getState().setSaveFormat(s.saveFormat);
		return true;
	} catch (err) {
		console.warn("sessionActions: ignoring an unusable session", err);
		return false;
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
): Promise<boolean> {
	try {
		const record = await loadSession(AUTOSAVE_SESSION_ID);
		if (!record) return false;
		if (!shouldApply()) {
			debugLog("saveload", "skipped the autosave: the session changed first");
			return false;
		}
		if (applySession(record.state)) {
			debugLog("saveload", "restored autosaved session");
			return true;
		}
		await deleteSession(AUTOSAVE_SESSION_ID);
		return false;
	} catch (err) {
		console.warn("sessionActions: could not restore the autosave", err);
		try {
			await deleteSession(AUTOSAVE_SESSION_ID);
		} catch {
			// why: storage is unusable; boot carries on with an empty railway.
		}
		return false;
	}
}
