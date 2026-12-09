import {
	createEmptyTimetable,
	isTimetableDocument,
	Map as Map_,
	serializeMap,
} from "@rail-op-sim/shared";
import { PlacementController } from "#/editor/PlacementController";
import { debugLog } from "#/lib/debugLogger";
import {
	decodeDocument,
	type LoadedDocument,
	type PickedDocument,
	pickAndReadDocuments,
} from "#/lib/documentFile";
import { applyLoadedMap, saveMap } from "#/lib/mapActions";
import { parseMapText } from "#/lib/mapFile";
import {
	applyLoadedTimetable,
	loadTimetable,
	saveTimetable,
} from "#/lib/timetableActions";
import { parseTimetableText } from "#/lib/timetableFile";
import { useImportNoticeStore } from "#/store/import-notice-store";
import { useModeStore } from "#/store/mode-store";
import { useTimetableStore } from "#/store/timetable-store";

/**
 * why: footer and hotkeys share one path, so a key never means two things.
 * Operate is a no-op: a worker session owns the canvas and neither document
 * is being edited.
 */

export function saveDocument(): void {
	switch (useModeStore.getState().mode) {
		case "railway":
			saveMap();
			break;
		case "timetable":
			saveTimetable();
			break;
		case "operate":
			// why: operate edits neither document, and saving mid-run is not implemented. Do not download the static map.
			break;
	}
}

async function loadTimetableDocument(): Promise<void> {
	// why: a rejected file's reason stays until dismissed; success or a cancelled picker clears it.
	const error = await loadTimetable();
	useTimetableStore.getState().setLoadError(error);
}

/** why: a `services` list is what tells a timetable from a map when both can be picked together. */
function isTimetableText(text: string, format: "json" | "yaml"): boolean {
	try {
		return isTimetableDocument(
			decodeDocument(text, format, (m) => new Error(m)),
		);
	} catch {
		return false;
	}
}

type RailwayOrTimetable =
	| { kind: "map"; data: ReturnType<typeof parseMapText> }
	| { kind: "timetable"; data: ReturnType<typeof parseTimetableText> };

/**
 * why: the railway is applied first, whatever order the files were listed.
 * A timetable judged against the old map would report errors the new one
 * does not have. A set that cannot make sense is refused whole, so a bad
 * pick never half-replaces the work.
 */
async function loadRailwayOrTimetable(): Promise<void> {
	try {
		const picked = await pickAndReadDocuments<RailwayOrTimetable>(
			(text, format) =>
				isTimetableText(text, format)
					? { kind: "timetable", data: parseTimetableText(text, format) }
					: { kind: "map", data: parseMapText(text, format) },
		);
		useTimetableStore
			.getState()
			.setLoadError(picked ? applyRailwayPick(picked) : null);
	} catch (err) {
		console.error("documentActions: failed to load file", err);
		useTimetableStore
			.getState()
			.setLoadError(
				err instanceof Error
					? err.message
					: "That file is not a railway or timetable.",
			);
	}
}

function applyRailwayPick(
	picked: PickedDocument<RailwayOrTimetable>[],
): string | null {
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
	if (map) applyLoadedMap({ data: map.data.data, format: map.format });
	return timetable
		? applyLoadedTimetable({
				data: timetable.data.data,
				format: timetable.format,
			})
		: null;
}

export async function loadDocument(): Promise<void> {
	switch (useModeStore.getState().mode) {
		case "railway":
			await loadRailwayOrTimetable();
			break;
		case "timetable":
			await loadTimetableDocument();
			break;
		case "operate":
			// why: loading would replace the canvas map underneath the running worker session.
			break;
	}
}

/** why: the autosave picks this up, so a refresh does not bring the old timetable back. */
export function clearTimetable(): void {
	useTimetableStore
		.getState()
		.replaceTimetable(
			createEmptyTimetable(),
			PlacementController.instance?.map ?? null,
		);
	debugLog("saveload", "cleared the timetable");
}

/**
 * why: the timetable is booked onto the railway, so an empty map would make
 * every service an error. Like opening a file, this drops the undo history.
 */
export function newRailway(): void {
	const controller = PlacementController.instance;
	if (!controller) return;
	controller.loadFromData(serializeMap(new Map_()));
	clearTimetable();
	useImportNoticeStore.getState().dismiss();
	debugLog("saveload", "started a new railway");
}
