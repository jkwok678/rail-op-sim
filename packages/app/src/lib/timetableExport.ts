import { describeCell, timetableTextList } from "@rail-op-sim/shared";
import { placement } from "#/editor/placement";
import { debugLog } from "#/lib/debugLogger";
import { downloadBlob } from "#/lib/documentFile";
import { fileSafe } from "#/lib/fileSafe";
import { fileStamp } from "#/lib/fileStamp";
import { useTimetableStore } from "#/store/timetable-store";

/** why: RailOS names it `Timetable dd-mm-yyyy hh.nn.ss; Railway; Timetable.txt`. Our railways have no title. */
function exportFileName(title: string | undefined, extension: string): string {
	const name = fileSafe(title ?? "");
	return `Timetable ${fileStamp(new Date())}${name ? `; ${name}` : ""}.${extension}`;
}

export function exportTimetableTextList(): void {
	const { timetable } = useTimetableStore.getState();
	const map = placement.current?.map;
	const text = timetableTextList(timetable, (cell) =>
		map ? describeCell(map, cell) : { name: null, isExit: false },
	);
	downloadBlob(
		new Blob([text], { type: "text/plain" }),
		exportFileName(timetable.title, "txt"),
	);
	debugLog("saveload", "exported the timetable as a text list");
}
