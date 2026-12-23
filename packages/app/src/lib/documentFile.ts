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

/**
 * why: loaded on first use, so the page does not wait for it. A failure to
 * load it says nothing about the document, so it gets its own message.
 */
async function loadYaml() {
	try {
		const { parse, stringify } = await import("yaml");
		return { parse, stringify };
	} catch (cause) {
		throw new Error(
			"The part of the app that handles YAML could not be loaded. Check your connection, or reload the page.",
			{ cause },
		);
	}
}

/** why: a save must work the moment it is asked for, even if the connection has gone or a new release has replaced the file. */
export function preloadFormat(format: DocumentFileFormat): void {
	// why: whoever needs it next tries again, and has somewhere to show the reason.
	if (format === "yaml") void loadYaml().catch(() => {});
}

export async function encodeDocument(
	data: unknown,
	format: DocumentFileFormat,
): Promise<string> {
	if (format === "yaml") {
		const yaml = await loadYaml();
		return yaml.stringify(data, {
			indent: 2,
			lineWidth: 0,
			// why: aliases would make a save unreadable as a document. Indices stay.
			aliasDuplicateObjects: false,
		});
	}
	return JSON.stringify(data, null, 2);
}

const NOTHING_SAVED = "Nothing was saved.";

/** why: a save that quietly wrote nothing would be taken for one that worked. */
export const saveProblem = (err: unknown): string =>
	`${NOTHING_SAVED} ${err instanceof Error ? err.message : String(err)}`;

/** why: loading reports in the same place, and a save must clear only its own message. */
export const isSaveProblem = (message: string | null): boolean =>
	message?.startsWith(NOTHING_SAVED) ?? false;

/** why: `onSyntaxError` lets each document type name a broken file in its own error class. */
export async function decodeDocument(
	text: string,
	format: DocumentFileFormat,
	onSyntaxError: (message: string) => Error,
): Promise<unknown> {
	const yaml = format === "yaml" ? await loadYaml() : null;
	try {
		return yaml ? yaml.parse(text) : JSON.parse(text);
	} catch {
		throw onSyntaxError(
			format === "yaml" ? "File is not valid YAML." : "File is not valid JSON.",
		);
	}
}

export async function downloadDocument(
	data: unknown,
	format: DocumentFileFormat,
	filename: string,
): Promise<void> {
	downloadBlob(
		new Blob([await encodeDocument(data, format)], {
			type: format === "yaml" ? "application/yaml" : "application/json",
		}),
		filename,
	);
}

export function downloadBlob(blob: Blob, filename: string): void {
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
	parse: (text: string, format: DocumentFileFormat) => Promise<T>,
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
				.then(async (text) => {
					const format = inferDocumentFormat(file.name, text);
					resolve({ data: await parse(text, format), format });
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
export function pickFiles(
	accept: string,
	{ multiple }: { multiple: boolean } = { multiple: true },
): Promise<File[] | null> {
	return new Promise((resolve) => {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = accept;
		input.multiple = multiple;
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
	parse: (text: string, format: DocumentFileFormat) => Promise<T>,
): Promise<PickedDocument<T>[] | null> {
	const files = await pickFiles(DOCUMENT_FILE_ACCEPT);
	if (!files) return null;
	return Promise.all(
		files.map(async (file) => {
			const text = await file.text();
			const format = inferDocumentFormat(file.name, text);
			try {
				return { name: file.name, data: await parse(text, format), format };
			} catch (err) {
				const reason = err instanceof Error ? err.message : String(err);
				throw new Error(`${file.name}: ${reason}`);
			}
		}),
	);
}
