import {
	InvalidTimetableError,
	parseTimetable,
	type Timetable,
} from "@rail-op-sim/shared";
import {
	type DocumentFileFormat,
	decodeDocument,
	downloadDocument,
	encodeDocument,
	type LoadedDocument,
	pickAndReadDocument,
} from "#/lib/documentFile";

/**
 * why: no structural check here to match `mapFile`'s, because `parseTimetable`
 * in the shared package runs the timetable through its Zod schema. All this
 * file adds is the encoding and the filename.
 */

export type TimetableFileFormat = DocumentFileFormat;

/** why: remembers the encoding so a later save can match the file that was opened. */
export type LoadedTimetableFile = LoadedDocument<Timetable>;

export function timetableFileName(format: TimetableFileFormat): string {
	return format === "yaml" ? "timetable.yaml" : "timetable.json";
}

export function encodeTimetable(
	timetable: Timetable,
	format: TimetableFileFormat,
): Promise<string> {
	return encodeDocument(timetable, format);
}

/**
 * why: bad YAML and a file that is not a timetable both throw
 * {@link InvalidTimetableError}. To whoever picked it they are the same problem.
 */
export async function parseTimetableText(
	text: string,
	format: TimetableFileFormat,
): Promise<Timetable> {
	const parsed = await decodeDocument(
		text,
		format,
		(message) => new InvalidTimetableError(message),
	);
	return parseTimetable(parsed);
}

export function downloadTimetable(
	timetable: Timetable,
	options: { format?: TimetableFileFormat; filename?: string } = {},
): Promise<void> {
	const format = options.format ?? "json";
	return downloadDocument(
		timetable,
		format,
		options.filename ?? timetableFileName(format),
	);
}

export function pickAndReadTimetableFile(): Promise<LoadedTimetableFile | null> {
	return pickAndReadDocument(parseTimetableText);
}
