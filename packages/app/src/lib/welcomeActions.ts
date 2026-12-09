import type { SerializedMap, Timetable } from "@rail-op-sim/shared";
import { PlacementController } from "#/editor/PlacementController";
import { debugLog } from "#/lib/debugLogger";
import { clearTimetable, newRailway } from "#/lib/documentActions";
import {
	type DocumentFileFormat,
	inferDocumentFormat,
} from "#/lib/documentFile";
import { applyLoadedMap } from "#/lib/mapActions";
import { parseMapText } from "#/lib/mapFile";
import { convertRailosFiles } from "#/lib/railosImport";
import type { RestoredSession } from "#/lib/sessionActions";
import { after } from "#/lib/timers";
import { applyLoadedTimetable } from "#/lib/timetableActions";
import { parseTimetableText } from "#/lib/timetableFile";
import { frameCells } from "#/lib/viewportActions";
import type { Scenario } from "#/scenarios";
import { useEditorStore } from "#/store/editor-store";
import { useImportNoticeStore } from "#/store/import-notice-store";
import { blockedReason, useModeStore } from "#/store/mode-store";
import { resumeNextSession } from "#/store/sim-bridge";

/**
 * why: each welcome choice is one call that either lands the user in a mode
 * or says why it could not, so the dialog decides only what to show.
 */

/** why: a null message means the user cancelled leaving operate, which needs no explanation. */
export type WelcomeResult =
	| { ok: true }
	| { ok: false; message: string | null };

const OK: WelcomeResult = { ok: true };
const CANCELLED: WelcomeResult = { ok: false, message: null };

export const RAILWAY_FILE_ACCEPT =
	".rly,.json,.yaml,.yml,application/json,application/yaml,text/yaml";
export const TIMETABLE_FILE_ACCEPT =
	".ttb,.json,.yaml,.yml,application/json,application/yaml,text/yaml";

/** why: `warnings` carries what a RailOS conversion skipped, so it can be shown once the file is applied; a saved file has none. */
export interface LoadedRailway {
	name: string;
	map: SerializedMap;
	format: DocumentFileFormat;
	warnings: string[];
}

export interface LoadedTimetable {
	name: string;
	timetable: Timetable;
	format: DocumentFileFormat;
	warnings: string[];
}

/** why: replacing the documents under a running session would strand it, so operate is left first, with its own confirm. */
function leaveOperate(): boolean {
	const { mode, setMode } = useModeStore.getState();
	return mode !== "operate" || setMode("railway");
}

const isRailos = (name: string, ext: string) =>
	name.toLowerCase().endsWith(`.${ext}`);

async function railosBytes(file: File) {
	return { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
}

/** why: a RailOS railway keeps the encoding the user already saves in, since it has none of its own. */
export async function readRailwayFile(file: File): Promise<LoadedRailway> {
	if (isRailos(file.name, "rly")) {
		const { railway, warnings } = convertRailosFiles([await railosBytes(file)]);
		if (!railway) throw new Error(`${file.name} is not a RailOS railway.`);
		return {
			name: file.name,
			map: railway.data,
			format: useEditorStore.getState().saveFormat,
			warnings,
		};
	}
	const text = await file.text();
	const format = inferDocumentFormat(file.name, text);
	try {
		return {
			name: file.name,
			map: parseMapText(text, format),
			format,
			warnings: [],
		};
	} catch (err) {
		throw new Error(`${file.name}: ${errorText(err)}`);
	}
}

export async function readTimetableFile(file: File): Promise<LoadedTimetable> {
	if (isRailos(file.name, "ttb")) {
		const { timetable, warnings } = convertRailosFiles([
			await railosBytes(file),
		]);
		if (!timetable) throw new Error(`${file.name} is not a RailOS timetable.`);
		return {
			name: file.name,
			timetable: timetable.data,
			format: useEditorStore.getState().saveFormat,
			warnings,
		};
	}
	const text = await file.text();
	const format = inferDocumentFormat(file.name, text);
	try {
		return {
			name: file.name,
			timetable: parseTimetableText(text, format),
			format,
			warnings: [],
		};
	} catch (err) {
		throw new Error(`${file.name}: ${errorText(err)}`);
	}
}

/**
 * why: after the mode change has laid out its side panel, so the railway is
 * framed in the space left for it rather than under the panel.
 */
function frameRailway(): void {
	after(0, () => {
		const controller = PlacementController.instance;
		if (!controller) return;
		const cells: { gx: number; gy: number }[] = [];
		controller.map.forEachTrack((t) => {
			cells.push({ gx: t.getLocationX(), gy: t.getLocationY() });
		});
		frameCells(controller.viewport, cells);
	});
}

const errorText = (err: unknown) =>
	err instanceof Error ? err.message : String(err);

/** why: the operate snapshot is handed over before the mode changes, because entering operate opens the session. */
export function resumeSession(session: RestoredSession): void {
	useImportNoticeStore.getState().dismiss();
	if (session.mode === "operate") resumeNextSession(session.operate);
	if (!useModeStore.getState().setMode(session.mode)) resumeNextSession(null);
	frameRailway();
	debugLog("store", `welcome: resumed in ${session.mode} mode`);
}

export function startNewRailway(): WelcomeResult {
	if (!leaveOperate()) return CANCELLED;
	useImportNoticeStore.getState().dismiss();
	newRailway();
	useModeStore.getState().setMode("railway");
	return OK;
}

/** why: a timetable is booked onto a railway, so the current one is used and must already be complete. */
export function startTimetable(): WelcomeResult {
	if (!leaveOperate()) return CANCELLED;
	const reason = blockedReason("timetable");
	if (reason) return { ok: false, message: reason };
	clearTimetable();
	useModeStore.getState().setMode("timetable");
	return OK;
}

/** why: shown after the documents are applied, so a refused mode switch still leaves the user knowing what was left out. */
function showImportWarnings(loaded: (LoadedRailway | LoadedTimetable)[]): void {
	const withWarnings = loaded.filter((l) => l.warnings.length > 0);
	useImportNoticeStore.getState().show(
		withWarnings.map((l) => l.name),
		withWarnings.flatMap((l) => l.warnings),
	);
}

export function startTimetableOn(railway: LoadedRailway): WelcomeResult {
	if (!leaveOperate()) return CANCELLED;
	applyLoadedMap({ data: railway.map, format: railway.format });
	showImportWarnings([railway]);
	frameRailway();
	return startTimetable();
}

/**
 * why: the documents stay loaded when operate is refused, so the user can
 * see and fix what is wrong in the editors.
 */
export function operateWith(
	railway: LoadedRailway,
	timetable: LoadedTimetable,
): WelcomeResult {
	if (!leaveOperate()) return CANCELLED;
	applyLoadedMap({ data: railway.map, format: railway.format });
	frameRailway();
	const loadMessage = applyLoadedTimetable({
		data: timetable.timetable,
		format: timetable.format,
	});
	showImportWarnings([railway, timetable]);
	if (useModeStore.getState().setMode("operate")) return OK;
	return {
		ok: false,
		message:
			loadMessage ?? blockedReason("operate") ?? "Operate is unavailable.",
	};
}

export async function loadScenario(
	scenario: Scenario,
	timetableId: string,
): Promise<{ railway: LoadedRailway; timetable: LoadedTimetable }> {
	const entry = scenario.timetables.find((t) => t.id === timetableId);
	if (!entry) {
		throw new Error(`${scenario.name} has no timetable "${timetableId}".`);
	}
	const [railwayText, timetableText] = await Promise.all([
		scenario.railway(),
		entry.load(),
	]);
	return {
		railway: {
			name: scenario.name,
			map: parseMapText(railwayText.default, "yaml"),
			format: "yaml",
			warnings: [],
		},
		timetable: {
			name: entry.label,
			timetable: parseTimetableText(timetableText.default, "yaml"),
			format: "yaml",
			warnings: [],
		},
	};
}
