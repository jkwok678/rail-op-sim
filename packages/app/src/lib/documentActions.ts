import {
	createEmptyTimetable,
	isTimetableDocument,
	Map as Map_,
	type SerializedMap,
	serializeMap,
	type Timetable,
} from "@rail-op-sim/shared";
import {
	decodeDocument,
	isSaveProblem,
	type LoadedDocument,
	type PickedDocument,
	pickAndReadDocuments,
	saveProblem,
} from "#/lib/documentFile";
import { frameRailway } from "#/lib/frameRailway";
import { saveMap } from "#/lib/mapActions";
import { parseMapText } from "#/lib/mapFile";
import { type ReplaceResult, replaceWork } from "#/lib/replaceWork";
import { saveTimetable } from "#/lib/timetableActions";
import {
	type LoadedTimetableFile,
	parseTimetableText,
	pickAndReadTimetableFile,
} from "#/lib/timetableFile";
import { useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import type { PromptHost } from "#/store/replace-prompt-store";
import { useTimetableStore } from "#/store/timetable-store";

/**
 * why: footer and hotkeys share one path, so a key never means two things.
 * Operate is a no-op: a worker session owns the canvas and neither document
 * is being edited.
 */

export async function saveDocument(): Promise<void> {
	const { setLoadError } = useTimetableStore.getState();
	try {
		switch (useModeStore.getState().mode) {
			case "railway":
				await saveMap();
				break;
			case "timetable":
				await saveTimetable();
				break;
			case "operate":
				// why: operate edits neither document, and saving mid-run is not implemented. Do not download the static map.
				break;
		}
		if (isSaveProblem(useTimetableStore.getState().loadError)) {
			setLoadError(null);
		}
	} catch (err) {
		console.error("documentActions: failed to save file", err);
		setLoadError(saveProblem(err));
	}
}

/** why: a rejected file changes nothing, and its reason stays until dismissed; success or a cancel clears it. */
async function loadReportingErrors(
	load: () => Promise<string | null>,
	fallback: string,
): Promise<void> {
	const { setLoadError } = useTimetableStore.getState();
	try {
		setLoadError(await load());
	} catch (err) {
		console.error("documentActions: failed to load file", err);
		setLoadError(err instanceof Error ? err.message : fallback);
	}
}

const problemOf = (result: ReplaceResult) =>
	result.replaced ? result.problem : null;

async function loadTimetableDocument(): Promise<string | null> {
	const timetable = await pickAndReadTimetableFile();
	if (!timetable) return null;
	return problemOf(
		await replaceWork({
			title: "Open this timetable?",
			confirm: "Replace timetable",
			timetable,
		}),
	);
}

/** why: a `services` list is what tells a timetable from a map when both can be picked together. */
async function isTimetableText(
	text: string,
	format: "json" | "yaml",
): Promise<boolean> {
	try {
		return isTimetableDocument(
			await decodeDocument(text, format, (m) => new Error(m)),
		);
	} catch {
		return false;
	}
}

type RailwayOrTimetable =
	| { kind: "map"; data: SerializedMap }
	| { kind: "timetable"; data: Timetable };

/**
 * why: the railway is applied first, whatever order the files were listed.
 * A timetable judged against the old map would report errors the new one
 * does not have. A set that cannot make sense is refused whole, so a bad
 * pick never half-replaces the work.
 */
async function loadRailwayOrTimetable(): Promise<string | null> {
	const picked = await pickAndReadDocuments<RailwayOrTimetable>(
		async (text, format) =>
			(await isTimetableText(text, format))
				? { kind: "timetable", data: await parseTimetableText(text, format) }
				: { kind: "map", data: await parseMapText(text, format) },
	);
	return picked ? applyRailwayPick(picked) : null;
}

async function applyRailwayPick(
	picked: PickedDocument<RailwayOrTimetable>[],
): Promise<string | null> {
	const maps: LoadedDocument<RailwayOrTimetable & { kind: "map" }>[] = [];
	const timetables: LoadedDocument<
		RailwayOrTimetable & { kind: "timetable" }
	>[] = [];
	for (const { data, format } of picked) {
		if (data.kind === "map") maps.push({ data, format });
		else timetables.push({ data, format });
	}
	if (maps.length > 1 || timetables.length > 1)
		return "Pick at most one railway and one timetable — nothing was loaded.";

	const [map] = maps;
	const [timetable] = timetables;
	const result = await replaceWork({
		title: `Open ${picked.map(({ name }) => name).join(" and ")}?`,
		confirm: "Replace and open",
		...(map ? { railway: { data: map.data.data, format: map.format } } : {}),
		...(timetable
			? {
					timetable: {
						data: timetable.data.data,
						format: timetable.format,
					},
				}
			: {}),
	});
	if (map && result.replaced) frameRailway();
	return problemOf(result);
}

export async function loadDocument(): Promise<void> {
	switch (useModeStore.getState().mode) {
		case "railway":
			await loadReportingErrors(
				loadRailwayOrTimetable,
				"That file is not a railway or timetable.",
			);
			break;
		case "timetable":
			await loadReportingErrors(
				loadTimetableDocument,
				"That file is not a timetable.",
			);
			break;
		case "operate":
			// why: loading would replace the canvas map underneath the running worker session.
			break;
	}
}

/** why: the autosave picks this up, so a refresh does not bring the old timetable back. */
export function clearTimetable(host?: PromptHost): Promise<ReplaceResult> {
	return replaceWork(
		{
			title: "Clear the timetable?",
			confirm: "Remove all services",
			timetable: emptyTimetable(),
		},
		host,
	);
}

/** why: the timetable is booked onto the railway, so an empty map would make every service an error. */
export function newRailway(host?: PromptHost): Promise<ReplaceResult> {
	const map = new Map_();
	// why: image size 1 makes a neighbour step of ±1 match the integer grid the app stores.
	map.setImageSize(1);
	return replaceWork(
		{
			title: "Start a new railway?",
			confirm: "Start new railway",
			railway: {
				data: serializeMap(map),
				format: useEditorStore.getState().saveFormat,
			},
			timetable: emptyTimetable(),
		},
		host,
	);
}

/** why: an empty document has no encoding of its own, so the user's stays. */
function emptyTimetable(): LoadedTimetableFile {
	return {
		data: createEmptyTimetable(),
		format: useEditorStore.getState().saveFormat,
	};
}
