import type { PlacementController } from "#/editor/PlacementController";
import { placement } from "#/editor/placement";
import { AUTOSAVE_ID, deleteSave, readSave, writeSave } from "#/lib/db";
import { debugLog } from "#/lib/debugLogger";
import {
	parseSavedState,
	type SavedDocuments,
	type SavedPlace,
} from "#/lib/savedState";
import { useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { useTimetableStore } from "#/store/timetable-store";

/**
 * why: a refresh must not wipe the session. The railway is applied before the
 * timetable, which is validated against the map.
 */

const AUTOSAVE_NAME = "Autosave";

/** why: what the welcome screen offers to resume once the documents are back in the editor. */
export interface RestoredSession extends SavedPlace {
	savedAt: number;
}

/** why: a session that failed has nothing worth resuming, and resuming it would fail again. */
export function capturePlace(): SavedPlace {
	const { mode } = useModeStore.getState();
	const { status, snapshot } = useOperateStore.getState();
	const resumable = mode === "operate" && status !== "error";
	return { mode, operate: resumable ? snapshot : null };
}

export function captureDocuments(
	controller: PlacementController,
): SavedDocuments {
	return {
		map: controller.serialize(),
		timetable: useTimetableStore.getState().timetable,
		saveFormat: useEditorStore.getState().saveFormat,
	};
}

interface DocumentsRevision {
	historyRevision: number;
	saveFormat: SavedDocuments["saveFormat"];
	timetable: SavedDocuments["timetable"];
}

/** why: tells whether the documents changed without serialising the railway to find out. */
export function documentsRevision(): DocumentsRevision {
	const { historyRevision, saveFormat } = useEditorStore.getState();
	const { timetable } = useTimetableStore.getState();
	return { historyRevision, saveFormat, timetable };
}

export function sameDocuments(
	a: DocumentsRevision,
	b: DocumentsRevision,
): boolean {
	return (
		a.historyRevision === b.historyRevision &&
		a.saveFormat === b.saveFormat &&
		a.timetable === b.timetable
	);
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
	const controller = placement.current;
	if (!controller) return null;
	try {
		const { documents, mode, operate } = parseSavedState(state);
		controller.loadFromData(documents.map);
		useTimetableStore
			.getState()
			.replaceTimetable(documents.timetable, controller.map);
		useEditorStore.getState().setSaveFormat(documents.saveFormat);
		return { mode, operate, savedAt };
	} catch (err) {
		console.warn("sessionActions: ignoring an unusable session", err);
		return null;
	}
}

export interface Autosave {
	/** why: resolves true only when a write happened. False means nothing to capture yet, or no storage. */
	save(): Promise<boolean>;
	/**
	 * why: `shouldApply` runs after the read: work done while it was in flight
	 * is newer and must not be overwritten.
	 */
	restore(shouldApply?: () => boolean): Promise<RestoredSession | null>;
}

/** why: one per tab, remembering which documents it last stored so that a save can leave them alone. */
export function createAutosave(): Autosave {
	let stored: { at: number; revision: DocumentsRevision } | null = null;

	return {
		async save() {
			const controller = placement.current;
			if (!controller) return false;
			let revision = documentsRevision();
			const at = await writeSave(AUTOSAVE_ID, AUTOSAVE_NAME, (storedAt) => {
				revision = documentsRevision();
				const current =
					stored !== null &&
					stored.at === storedAt &&
					sameDocuments(stored.revision, revision);
				return {
					...capturePlace(),
					documents: current ? null : captureDocuments(controller),
				};
			});
			if (at === null) return false;
			stored = { at, revision };
			debugLog("saveload", "autosaved session");
			return true;
		},

		async restore(shouldApply = () => true) {
			try {
				const save = await readSave(AUTOSAVE_ID);
				if (!save) return null;
				if (!shouldApply()) {
					debugLog(
						"saveload",
						"skipped the autosave: the session changed first",
					);
					return null;
				}
				const restored = applySession(save.state, save.savedAt);
				if (restored) {
					stored = { at: save.documentsAt, revision: documentsRevision() };
					debugLog("saveload", "restored autosaved session");
					return restored;
				}
				// why: one that cannot be applied would trip every later boot.
				await deleteSave(AUTOSAVE_ID);
			} catch (err) {
				// why: a read that failed says nothing about what is stored, so it is left for the next boot.
				console.warn("sessionActions: could not restore the autosave", err);
			}
			return null;
		},
	};
}
