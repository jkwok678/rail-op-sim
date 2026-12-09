import {
	convertRailosRailway,
	convertRailosTimetable,
	parseSerializedMap,
	parseTimetable,
	type SerializedMap,
	serializeMap,
	type Timetable,
} from "@rail-op-sim/shared";
import { debugLog } from "#/lib/debugLogger";
import {
	type DocumentFileFormat,
	downloadDocument,
	pickFiles,
} from "#/lib/documentFile";
import { applyLoadedMap } from "#/lib/mapActions";
import { applyLoadedTimetable } from "#/lib/timetableActions";
import { useImportNoticeStore } from "#/store/import-notice-store";

/**
 * why: the same converter the CLI runs, so a file converted here and one
 * converted on the command line are the same document.
 */

export interface RailosSourceFile {
	name: string;
	bytes: Uint8Array;
}

/** why: either document may be missing, never both. A pick is one railway, one timetable, or both. */
export interface RailosImport {
	railway?: { name: string; data: SerializedMap; summary: string };
	timetable?: { name: string; data: Timetable; summary: string };
	warnings: string[];
}

/** why: a refused set changes nothing, so a bad pick cannot half-replace the editor. */
export class RailosImportError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "RailosImportError";
	}
}

const RAILOS_ACCEPT = ".rly,.ttb";

/** why: RailOS writes Latin-1. UTF-8 would mangle £ and accents. */
function decodeLatin1(bytes: Uint8Array): string {
	return new TextDecoder("latin1").decode(bytes);
}

const extensionOf = (name: string): string =>
	name.slice(name.lastIndexOf(".") + 1).toLowerCase();

const baseName = (name: string): string => name.replace(/\.[^.]*$/, "");

const plural = (n: number, word: string) =>
	`${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;

/**
 * why: a set that does not make sense, or a file the converter cannot read,
 * throws and names the file. The output then passes the same schema gate as
 * an opened file, so a converter bug is refused here instead of reaching the
 * editor.
 */
export function convertRailosFiles(files: RailosSourceFile[]): RailosImport {
	const rly = files.filter((f) => extensionOf(f.name) === "rly");
	const ttb = files.filter((f) => extensionOf(f.name) === "ttb");
	const other = files.filter((f) => !rly.includes(f) && !ttb.includes(f));
	const [stray] = other;
	if (stray) {
		throw new RailosImportError(
			`${stray.name} is not a RailOS file — pick a .rly railway and/or a .ttb timetable.`,
		);
	}
	if (rly.length > 1 || ttb.length > 1 || files.length === 0) {
		throw new RailosImportError(
			"Pick one .rly railway, one .ttb timetable, or one of each.",
		);
	}

	const result: RailosImport = { warnings: [] };
	const [railwayFile] = rly;
	const [timetableFile] = ttb;

	if (railwayFile) {
		const converted = withFileName(railwayFile, () => {
			const railway = convertRailosRailway(decodeLatin1(railwayFile.bytes));
			return {
				...railway,
				data: parseSerializedMap(serializeMap(railway.map)),
			};
		});
		const { trackElements, otherElements, labels } = converted.counts;
		result.railway = {
			name: railwayFile.name,
			data: converted.data,
			summary: `${plural(trackElements, "track element")}, ${plural(otherElements, "other element")}, ${plural(labels, "label")}`,
		};
		result.warnings.push(...converted.warnings);
	}
	if (timetableFile) {
		const converted = withFileName(timetableFile, () => {
			const timetable = convertRailosTimetable(
				decodeLatin1(timetableFile.bytes),
				{ title: baseName(timetableFile.name) },
			);
			return { ...timetable, data: parseTimetable(timetable.timetable) };
		});
		result.timetable = {
			name: timetableFile.name,
			data: converted.data,
			summary: plural(converted.timetable.services.length, "service"),
		};
		result.warnings.push(...converted.warnings);
	}
	return result;
}

function withFileName<T>(file: RailosSourceFile, convert: () => T): T {
	try {
		return convert();
	} catch (err) {
		const reason = err instanceof Error ? err.message : String(err);
		throw new RailosImportError(`${file.name}: ${reason}`);
	}
}

/** why: must run from a user gesture, or the browser will not open the picker. */
export async function pickRailosFiles(): Promise<RailosSourceFile[] | null> {
	const files = await pickFiles(RAILOS_ACCEPT);
	if (!files) return null;
	return Promise.all(
		files.map(async (f) => ({
			name: f.name,
			bytes: new Uint8Array(await f.arrayBuffer()),
		})),
	);
}

export function railosDownloadNames(
	result: RailosImport,
	format: DocumentFileFormat = "json",
): {
	railway?: string;
	timetable?: string;
} {
	return {
		...(result.railway
			? { railway: `${baseName(result.railway.name)}.railway.${format}` }
			: {}),
		...(result.timetable
			? { timetable: `${baseName(result.timetable.name)}.timetable.${format}` }
			: {}),
	};
}

/** why: a download leaves the editor untouched, so trying an import does not replace the session. */
export function downloadRailosImport(
	result: RailosImport,
	format: DocumentFileFormat = "json",
): void {
	const names = railosDownloadNames(result, format);
	if (result.railway && names.railway) {
		downloadDocument(result.railway.data, format, names.railway);
	}
	if (result.timetable && names.timetable) {
		downloadDocument(result.timetable.data, format, names.timetable);
	}
	debugLog("saveload", `downloaded a RailOS import as ${format.toUpperCase()}`);
}

/**
 * why: railway first, so the timetable is validated against the railway it
 * lands on. The returned message is what blocks Operate.
 */
export function openRailosImport(
	result: RailosImport,
	format: DocumentFileFormat = "json",
): string | null {
	useImportNoticeStore.getState().dismiss();
	if (result.railway) {
		applyLoadedMap({ data: result.railway.data, format });
	}
	const message = result.timetable
		? applyLoadedTimetable({ data: result.timetable.data, format })
		: null;
	debugLog("saveload", "opened a RailOS import in the editor");
	return message;
}
