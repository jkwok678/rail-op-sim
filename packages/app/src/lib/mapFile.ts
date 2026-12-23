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

/** why: encoding lives in `documentFile`; this file only says what counts as a map. */

export type MapFileFormat = DocumentFileFormat;

/** why: remembers the encoding so a later save can match the file that was opened. */
export type LoadedMapFile = LoadedDocument<SerializedMap>;

export class InvalidMapFileError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "InvalidMapFileError";
	}
}

export const MAP_FILE_STEM = "railway";

export function mapFileName(format: MapFileFormat): string {
	return `${MAP_FILE_STEM}.${format}`;
}

export function inferMapFileFormat(
	filename?: string,
	text?: string,
): MapFileFormat {
	return inferDocumentFormat(filename, text);
}

export function encodeMap(
	data: SerializedMap,
	format: MapFileFormat,
): Promise<string> {
	return encodeDocument(data, format);
}

export async function parseMapText(
	text: string,
	format: MapFileFormat,
): Promise<SerializedMap> {
	const parsed = await decodeDocument(
		text,
		format,
		(message) => new InvalidMapFileError(message),
	);
	return readSerializedMap(parsed);
}

export function downloadMap(
	data: SerializedMap,
	options: { format?: MapFileFormat; filename?: string } = {},
): Promise<void> {
	const format = options.format ?? "json";
	return downloadDocument(
		data,
		format,
		options.filename ?? mapFileName(format),
	);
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
