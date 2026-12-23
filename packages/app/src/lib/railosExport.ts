import { encodeRailosText, writeRailosTimetable } from "@rail-op-sim/shared";
import { debugLog } from "#/lib/debugLogger";
import { downloadBlob } from "#/lib/documentFile";
import { useImportNoticeStore } from "#/store/import-notice-store";
import { useTimetableStore } from "#/store/timetable-store";

/** why: the characters Windows refuses in a file name, since RailOS runs there. */
const fileSafe = (title: string): string =>
	title.replace(/[\\/:*?"<>|\p{Cc}]/gu, "-").replace(/^\s+|[\s.]+$/g, "");

/** why: a separate download, not a save format, because a .ttb can lose parts of the timetable and never stands in for a save. */
export function exportRailosTimetable(): void {
	const { timetable } = useTimetableStore.getState();
	const { text, warnings } = writeRailosTimetable(timetable);
	const title = timetable.title ?? "";
	const name = fileSafe(title) || "timetable";
	// why: RailOS has no title but the file name.
	if (title !== "" && name !== title) {
		warnings.unshift(`The title "${title}" was written as "${name}".`);
	}
	const fileName = `${name}.ttb`;
	downloadBlob(new Blob([encodeRailosText(text)]), fileName);
	useImportNoticeStore.getState().showExport(fileName, warnings);
	debugLog("saveload", "exported the timetable for RailOS");
}
