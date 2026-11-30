import {
	InvalidMapError,
	parseSerializedMap,
	type SerializedMap,
} from "@rail-op-sim/shared";
import {
	type DocumentFileFormat,
	decodeDocument,
	downloadDocument,
	encodeDocument,
	inferDocumentFormat,
	type LoadedDocument,
} from "#/lib/documentFile";

/**
 * Saving and loading a {@link SerializedMap} as a local JSON or YAML file.
 *
 * The file handling itself lives in `documentFile` and is shared with the
 * timetable; what is left here is the part that is specific to a map — what
 * counts as one, what a map file is called, and the error a bad one raises.
 */

/** On-disk encodings of a {@link SerializedMap}. Same object, different text. */
export type MapFileFormat = DocumentFileFormat;

/** A map document plus the encoding it was read from (so a later save can match). */
export type LoadedMapFile = LoadedDocument<SerializedMap>;

/** Thrown when a picked file cannot be parsed as a supported map document. */
export class InvalidMapFileError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "InvalidMapFileError";
	}
}

/** Default download name for each encoding. */
export function mapFileName(format: MapFileFormat): string {
	return format === "yaml" ? "railway.yaml" : "railway.json";
}

/**
 * Pick an encoding from a filename, falling back to the first non-whitespace
 * character of the text (JSON objects/arrays start with `{`/`[`).
 */
export function inferMapFileFormat(
	filename?: string,
	text?: string,
): MapFileFormat {
	return inferDocumentFormat(filename, text);
}

/** Serialise `data` as pretty-printed JSON or block-style YAML. */
export function encodeMap(data: SerializedMap, format: MapFileFormat): string {
	return encodeDocument(data, format);
}

/** Parse `text` as `format` and check it is a supported {@link SerializedMap}. */
export function parseMapText(
	text: string,
	format: MapFileFormat,
): SerializedMap {
	const parsed = decodeDocument(
		text,
		format,
		(message) => new InvalidMapFileError(message),
	);
	return readSerializedMap(parsed);
}

/** Trigger a browser download of `data` in `format` (JSON if omitted). */
export function downloadMap(
	data: SerializedMap,
	options: { format?: MapFileFormat; filename?: string } = {},
): void {
	const format = options.format ?? "json";
	downloadDocument(data, format, options.filename ?? mapFileName(format));
}

/** why: rethrown as {@link InvalidMapFileError} so a bad file and bad syntax reach the UI as one error class. */
function readSerializedMap(value: unknown): SerializedMap {
	try {
		return parseSerializedMap(value);
	} catch (err) {
		if (err instanceof InvalidMapError) {
			throw new InvalidMapFileError(err.message);
		}
		throw err;
	}
}
