import { PlacementController } from "#/editor/PlacementController";
import { debugLog } from "#/lib/debugLogger";
import {
	downloadTimetable,
	type LoadedTimetableFile,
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
