import type {
	EngineSnapshot,
	SerializedMap,
	Timetable,
} from "@rail-op-sim/shared";
import Dexie, { type EntityTable } from "dexie";
import type { DocumentFileFormat } from "#/lib/documentFile";
import type { AppMode } from "#/store/mode-store";

/**
 * why: opened lazily, so importing this module during SSR never touches
 * `indexedDB`. With none, every call resolves to nothing rather than throwing.
 */

/** why: bump when {@link SessionState} changes shape, so an old autosave is not read as the new one. */
export const SESSION_STATE_VERSION = 2;

/** why: the one session the editor writes itself, distinct from a named save. */
export const AUTOSAVE_SESSION_ID = "autosave";

/** why: a refresh must not lose the railway, its timetable, the encoding, or a session part way through. */
export interface SessionState {
	version: typeof SESSION_STATE_VERSION;
	map: SerializedMap;
	timetable: Timetable;
	saveFormat: DocumentFileFormat;
	/** why: resume returns to the mode the user left. */
	mode: AppMode;
	/** why: the operate session as it stood, or null when none was open. */
	operate: EngineSnapshot | null;
}

export interface SessionRecord {
	id: string;
	name: string;
	description: string;
	createdAt: number;
	updatedAt: number;
	state: SessionState;
}

class SessionDatabase extends Dexie {
	sessions!: EntityTable<SessionRecord, "id">;

	constructor() {
		super("rail-op-sim");
		this.version(1).stores({ sessions: "id, updatedAt" });
	}
}

let database: SessionDatabase | null = null;

function getDatabase(): SessionDatabase | null {
	if (typeof indexedDB === "undefined") return null;
	if (!database) database = new SessionDatabase();
	return database;
}

/** why: keep the `createdAt` of a record being replaced. Resolves false when there is no IndexedDB. */
export async function saveSession(record: SessionRecord): Promise<boolean> {
	const db = getDatabase();
	if (!db) return false;
	await db.transaction("rw", db.sessions, async () => {
		const existing = await db.sessions.get(record.id);
		await db.sessions.put({
			...record,
			createdAt: existing?.createdAt ?? record.createdAt,
		});
	});
	return true;
}

export async function loadSession(id: string): Promise<SessionRecord | null> {
	const db = getDatabase();
	if (!db) return null;
	return (await db.sessions.get(id)) ?? null;
}

export async function listSessions(): Promise<SessionRecord[]> {
	const db = getDatabase();
	if (!db) return [];
	return db.sessions.orderBy("updatedAt").reverse().toArray();
}

export async function deleteSession(id: string): Promise<void> {
	const db = getDatabase();
	if (!db) return;
	await db.sessions.delete(id);
}
