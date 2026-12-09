import { PlacementController } from "#/editor/PlacementController";
import { debugLog } from "#/lib/debugLogger";
import { downloadMap, type LoadedMapFile } from "#/lib/mapFile";
import { useEditorStore } from "#/store/editor-store";
import { useImportNoticeStore } from "#/store/import-notice-store";

/** why: shared by the footer and the hotkeys, so the two save paths cannot drift. */

export function saveMap(): void {
	const controller = PlacementController.instance;
	if (!controller) return;
	const format = useEditorStore.getState().saveFormat;
	downloadMap(controller.serialize(), { format });
	debugLog("saveload", `saved map to file (${format})`);
}

export function applyLoadedMap(loaded: LoadedMapFile): void {
	const controller = PlacementController.instance;
	if (!controller) return;
	controller.loadFromData(loaded.data);
	// why: a new railway replaces whatever warnings belonged to an earlier import.
	useImportNoticeStore.getState().dismiss();
	// why: the next save stays in the file's encoding, so Cmd+S does not rewrite YAML as JSON.
	useEditorStore.getState().setSaveFormat(loaded.format);
	debugLog("saveload", `loaded map from file (${loaded.format})`);
}
