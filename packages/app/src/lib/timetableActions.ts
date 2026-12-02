import { PlacementController } from "#/editor/PlacementController";
import { debugLog } from "#/lib/debugLogger";
import {
	downloadTimetable,
	type LoadedTimetableFile,
	pickAndReadTimetableFile,
} from "#/lib/timetableFile";
import { useEditorStore } from "#/store/editor-store";
import { useTimetableStore } from "#/store/timetable-store";

/**
 * why: shared by the buttons and the hotkeys. One session encoding, so the
 * timetable cannot be written in a format the map disagrees with.
 */

export function saveTimetable(): void {
	const { timetable } = useTimetableStore.getState();
	const format = useEditorStore.getState().saveFormat;
	downloadTimetable(timetable, { format });
	debugLog("saveload", `saved timetable to file (${format})`);
}

export function applyLoadedTimetable(
	loaded: LoadedTimetableFile,
): string | null {
	useTimetableStore
		.getState()
		.replaceTimetable(loaded.data, PlacementController.instance?.map ?? null);
	useEditorStore.getState().setSaveFormat(loaded.format);
	debugLog("saveload", `loaded timetable from file (${loaded.format})`);
	return describeLoadedIssues();
}

export async function loadTimetable(): Promise<string | null> {
	try {
		// why: the picker must open from this user gesture; a keydown still carries activation.
		const loaded = await pickAndReadTimetableFile();
		if (!loaded) return null;
		return applyLoadedTimetable(loaded);
	} catch (err) {
		// why: a rejected file leaves the editor as it was; the message goes back and nothing is replaced.
		const message =
			err instanceof Error ? err.message : "That file is not a timetable.";
		console.error("timetableActions: failed to load timetable file", err);
		return message;
	}
}

/**
 * why: a file can parse and still fail validation. Operate only says "fix the
 * errors", so this names the first one.
 */
function describeLoadedIssues(): string | null {
	const errors = useTimetableStore
		.getState()
		.issues.filter((issue) => issue.severity === "error");
	const [first] = errors;
	if (!first) return null;
	const more = errors.length > 1 ? ` (and ${errors.length - 1} more)` : "";
	return `Timetable loaded with ${errors.length === 1 ? "an error" : `${errors.length} errors`}, so Operate is unavailable: ${first.message}${more}`;
}
