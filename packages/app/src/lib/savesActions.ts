import { deserializeMap, Map as Map_ } from "@rail-op-sim/shared";
import { z } from "zod";
import type { PlacementController } from "#/editor/PlacementController";
import { placement } from "#/editor/placement";
import {
	AUTOSAVE_ID,
	canStoreSaves,
	deleteSave,
	listSaves,
	readSave,
	renameSave,
	type SaveRecord,
	writeSave,
} from "#/lib/db";
import { saveProblem } from "#/lib/documentFile";
import { showHome } from "#/lib/frameRailway";
import { replaceWork } from "#/lib/replaceWork";
import {
	parseSavedState,
	type SavedState,
	storedSession,
} from "#/lib/savedState";
import { captureDocuments, capturePlace } from "#/lib/sessionActions";
import { errorText, restoreMode } from "#/lib/welcomeActions";
import { useSavesStore } from "#/store/saves-store";
import { refreshSnapshot } from "#/store/sim-bridge";
import { useWelcomeStore } from "#/store/welcome-store";

/**
 * why: a named save is a copy. Work carries on in the autosave, so only
 * saving under the same name again ever changes one.
 */

const { getState, setState } = useSavesStore;

async function namedSaves(): Promise<SaveRecord[]> {
	if (!canStoreSaves()) throw new Error("This browser cannot store saves.");
	return (await listSaves()).filter(({ id }) => id !== AUTOSAVE_ID);
}

async function refreshList(): Promise<void> {
	setState({ saves: await namedSaves() });
}

export async function showSaves(): Promise<void> {
	setState({ open: true, saves: null, sessionLostIn: null });
	getState().setStep(null);
	try {
		await refreshList();
	} catch (err) {
		setState({ problem: `Your saves could not be read. ${errorText(err)}` });
	}
}

/** why: one at a time, so a second click cannot start a write or a question over the first. */
async function run(work: () => Promise<void>): Promise<void> {
	if (getState().busy) return;
	setState({ busy: true, problem: null, notice: null });
	try {
		await work();
	} catch (err) {
		console.warn("savesActions: failed", err);
		setState({ problem: errorText(err) });
	}
	setState({ busy: false });
}

function checkedName(typed: string): string {
	const name = typed.trim();
	if (name === "") throw new Error("Enter a name for the save.");
	return name;
}

/** why: read from storage, not the list on screen, because another tab may have saved since. */
async function saveCalled(name: string): Promise<SaveRecord | undefined> {
	const key = name.toLowerCase();
	return (await namedSaves()).find((s) => s.name.toLowerCase() === key);
}

function editor(): PlacementController {
	const controller = placement.current;
	if (!controller) throw new Error("The editor is not ready.");
	return controller;
}

async function writeCopy(id: string, name: string): Promise<void> {
	const controller = editor();
	await refreshSnapshot();
	await writeSave(id, name, () => {
		// why: on the welcome screen the autosaved session is only on offer, and the stores do not hold it yet.
		const { mode, operate } =
			useWelcomeStore.getState().resume ?? capturePlace();
		return { mode, operate, documents: captureDocuments(controller) };
	});
}

export function saveAs(typed: string, replace = false): Promise<void> {
	return run(async () => {
		const name = checkedName(typed);
		const existing = await saveCalled(name);
		if (existing && !replace) {
			setState({ step: { kind: "replace", id: existing.id, name } });
			return;
		}
		try {
			await writeCopy(existing?.id ?? crypto.randomUUID(), name);
		} catch (err) {
			throw new Error(saveProblem(err));
		}
		setState({ step: null, notice: `Saved “${name}”.` });
		await refreshList();
	});
}

export function rename(save: SaveRecord, typed: string): Promise<void> {
	return run(async () => {
		const name = checkedName(typed);
		const existing = await saveCalled(name);
		if (existing && existing.id !== save.id) {
			throw new Error(`There is already a save called “${existing.name}”.`);
		}
		await renameSave(save.id, name);
		setState({ step: null });
		await refreshList();
	});
}

export function remove(save: SaveRecord): Promise<void> {
	return run(async () => {
		await deleteSave(save.id);
		setState({ step: null, notice: `Deleted “${save.name}”.` });
		await refreshList();
	});
}

/** why: everything that can fail does so here, before a running session is given up for a save that will not load. */
function readState(stored: unknown): SavedState {
	try {
		const state = parseSavedState(stored);
		deserializeMap(state.documents.map, new Map_());
		return state;
	} catch (err) {
		throw new Error(
			`This save cannot be opened. ${err instanceof z.ZodError ? "Part of it is missing or damaged." : errorText(err)}`,
		);
	}
}

/** why: the railway and timetable are still good, so a lost session is said once and then accepted, not refused for ever. */
function checkSession(save: SaveRecord, stored: unknown, state: SavedState) {
	if (state.operate !== null || !storedSession(stored)) return;
	if (getState().sessionLostIn === save.id) return;
	setState({ sessionLostIn: save.id });
	throw new Error(
		`The session in “${save.name}” cannot be resumed, as it is damaged or from another version. Open it again to start its timetable from the beginning.`,
	);
}

export function openSave(save: SaveRecord): Promise<void> {
	return run(async () => {
		setState({ step: null });
		editor();
		const stored = await readSave(save.id);
		if (!stored) throw new Error("That save is no longer there.");
		const state = readState(stored.state);
		checkSession(save, stored.state, state);
		// why: closed while it was being read, so there is nowhere left to ask.
		if (!getState().open) return;

		const { documents, mode, operate } = state;
		const { map, timetable, saveFormat: format } = documents;
		const { replaced } = await replaceWork(
			{
				title: `Open “${save.name}”?`,
				confirm: "Replace and open",
				railway: { data: map, format },
				timetable: { data: timetable, format },
			},
			"saves",
		);
		if (!replaced) return;
		getState().close();
		useWelcomeStore.getState().close();
		restoreMode({ mode, operate, savedAt: stored.savedAt });
		showHome();
	});
}
