import { parse as parseYaml, stringify as stringifyYaml } from "yaml";

/**
 * why: one encoding path for the map and the timetable, so "save as YAML
 * because the map was YAML" cannot disagree with itself. Free of the model
 * and pixi, so a component or the server can import it.
 */

export type DocumentFileFormat = "json" | "yaml";

/** why: `.yml` is accepted too; browsers and authors use it interchangeably with `.yaml`. */
const DOCUMENT_FILE_ACCEPT =
	"application/json,.json,application/yaml,text/yaml,.yaml,.yml";

export interface LoadedDocument<T> {
	data: T;
	format: DocumentFileFormat;
}

/** why: with no extension, JSON objects and arrays start with `{` or `[`; anything else is YAML. */
export function inferDocumentFormat(
	filename?: string,
	text?: string,
): DocumentFileFormat {
	const lower = filename?.toLowerCase() ?? "";
	if (lower.endsWith(".yaml") || lower.endsWith(".yml")) return "yaml";
	if (lower.endsWith(".json")) return "json";
	const trimmed = text?.trimStart() ?? "";
	if (trimmed.startsWith("{") || trimmed.startsWith("[")) return "json";
	return "yaml";
}

export function encodeDocument(
	data: unknown,
	format: DocumentFileFormat,
): string {
	if (format === "yaml") {
		return stringifyYaml(data, {
			indent: 2,
			lineWidth: 0,
			// why: aliases would make a save unreadable as a document. Indices stay.
			aliasDuplicateObjects: false,
		});
	}
	return JSON.stringify(data, null, 2);
}

/** why: `onSyntaxError` lets each document type name a broken file in its own error class. */
export function decodeDocument(
	text: string,
	format: DocumentFileFormat,
	onSyntaxError: (message: string) => Error,
): unknown {
	try {
		return format === "yaml" ? parseYaml(text) : JSON.parse(text);
	} catch {
		throw onSyntaxError(
			format === "yaml" ? "File is not valid YAML." : "File is not valid JSON.",
		);
	}
}

export function downloadDocument(
	data: unknown,
	format: DocumentFileFormat,
	filename: string,
): void {
	const blob = new Blob([encodeDocument(data, format)], {
		type: format === "yaml" ? "application/yaml" : "application/json",
	});
	const url = URL.createObjectURL(blob);
	const a = document.createElement("a");
	a.href = url;
	a.download = filename;
	document.body.appendChild(a);
	a.click();
	a.remove();
	URL.revokeObjectURL(url);
}

/**
 * why: `parse` rejects a file that decodes but is the wrong document, so it
 * never reaches the editor. Resolves null when the picker is cancelled.
 */
export function pickAndReadDocument<T>(
	parse: (text: string, format: DocumentFileFormat) => T,
): Promise<LoadedDocument<T> | null> {
	return new Promise((resolve, reject) => {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = DOCUMENT_FILE_ACCEPT;

		// why: `cancel` is how supporting browsers report a dismissed dialog. Without it a dismiss never resolves.
		input.addEventListener("cancel", () => resolve(null));

		input.addEventListener("change", () => {
			const file = input.files?.[0];
			if (!file) {
				resolve(null);
				return;
			}
			file
				.text()
				.then((text) => {
					const format = inferDocumentFormat(file.name, text);
					resolve({ data: parse(text, format), format });
				})
				.catch(reject);
		});

		input.click();
	});
}

export interface PickedDocument<T> extends LoadedDocument<T> {
	name: string;
}

/** why: must run from a user gesture, or the browser will not open the picker. */
export function pickFiles(accept: string): Promise<File[] | null> {
	return new Promise((resolve) => {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = accept;
		input.multiple = true;
		input.addEventListener("cancel", () => resolve(null));
		input.addEventListener("change", () => {
			const files = Array.from(input.files ?? []);
			resolve(files.length === 0 ? null : files);
		});
		input.click();
	});
}

/**
 * why: one rejected file rejects the whole pick, so the caller can refuse a
 * bad set without having half-applied it.
 */
export async function pickAndReadDocuments<T>(
	parse: (text: string, format: DocumentFileFormat) => T,
): Promise<PickedDocument<T>[] | null> {
	const files = await pickFiles(DOCUMENT_FILE_ACCEPT);
	if (!files) return null;
	return Promise.all(
		files.map(async (file) => {
			const text = await file.text();
			const format = inferDocumentFormat(file.name, text);
			try {
				return { name: file.name, data: parse(text, format), format };
			} catch (err) {
				const reason = err instanceof Error ? err.message : String(err);
				throw new Error(`${file.name}: ${reason}`);
			}
		}),
	);
}
