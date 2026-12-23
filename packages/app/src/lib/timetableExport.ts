import {
	type Cell,
	describeCell,
	timetableSpreadsheet,
	timetableTextList,
} from "@rail-op-sim/shared";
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

function describePlace(cell: Cell) {
	const map = placement.current?.map;
	return map ? describeCell(map, cell) : { name: null, isExit: false };
}

export function exportTimetableTextList(): void {
	const { timetable } = useTimetableStore.getState();
	downloadBlob(
		new Blob([timetableTextList(timetable, describePlace)], {
			type: "text/plain",
		}),
		exportFileName(timetable.title, "txt"),
	);
	debugLog("saveload", "exported the timetable as a text list");
}

export function exportTimetableSpreadsheet(): void {
	const { timetable } = useTimetableStore.getState();
	downloadBlob(
		new Blob([timetableSpreadsheet(timetable, describePlace)], {
			type: "text/csv",
		}),
		exportFileName(timetable.title, "csv"),
	);
	debugLog("saveload", "exported the timetable as a spreadsheet");
}
