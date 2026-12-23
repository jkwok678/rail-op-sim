import {
	type EngineSnapshot,
	type PictureImage,
	withoutPictures,
} from "@rail-op-sim/shared";
import Dexie, { type EntityTable } from "dexie";
import {
	readLegacySession,
	type SavedDocuments,
	type SavedPlace,
} from "#/lib/savedState";
import type { AppMode } from "#/store/mode-store";

/**
 * why: opened lazily, so importing this module during SSR never touches
 * `indexedDB`. With none, every call resolves to nothing rather than throwing.
 */

/** why: the one save the editor writes itself, distinct from a named one. */
export const AUTOSAVE_ID = "autosave";

export interface SaveRecord {
	id: string;
	name: string;
	createdAt: number;
	updatedAt: number;
	mode: AppMode;
	/**
	 * why: stamps the documents this save goes with. Another tab that replaces
	 * them changes the stamp, which is how this one knows to write its own again.
	 */
	documentsAt: number;
}

/** why: the documents cannot change during a session, so its frequent saves must not rewrite them. */
interface DocumentsRecord extends SavedDocuments {
	id: string;
}

/**
 * why: up to 10 MB, so the autosave must not rewrite them with each edit. Each
 * save has a row of its own, so replacing or deleting one cannot take a
 * picture from another.
 */
interface PicturesRecord {
	id: string;
	images: PictureImage[];
}

interface OperateRecord {
	id: string;
	documentsAt: number;
	snapshot: EngineSnapshot;
}

export interface SaveContents extends SavedPlace {
	/** why: null when the ones already stored are still right. */
	documents: SavedDocuments | null;
}

/** why: an older build may have written `state`, so the caller has to parse it. */
export interface StoredSave {
	savedAt: number;
	documentsAt: number;
	state: unknown;
}

class SaveDatabase extends Dexie {
	/** why: where builds before version 2 kept everything in one record. Only read, to move what it holds. */
	sessions!: EntityTable<{ id: string }, "id">;
	saves!: EntityTable<SaveRecord, "id">;
	documents!: EntityTable<DocumentsRecord, "id">;
	operate!: EntityTable<OperateRecord, "id">;
	pictures!: EntityTable<PicturesRecord, "id">;

	constructor() {
		super("rail-op-sim");
		this.version(1).stores({ sessions: "id, updatedAt" });
		this.version(2).stores({
			saves: "id, updatedAt",
			documents: "id",
			operate: "id",
		});
		this.version(3).stores({ pictures: "id" });
	}
}

let database: SaveDatabase | null = null;

/** why: without it every call quietly does nothing, which a list would show as having no saves. */
export const canStoreSaves = (): boolean => typeof indexedDB !== "undefined";

function getDatabase(): SaveDatabase | null {
	if (!canStoreSaves()) return null;
	if (!database) database = new SaveDatabase();
	return database;
}

/** why: what this tab knows the autosave to hold. Another tab that writes changes the stamp, and then this says nothing. */
let autosaved: { documentsAt: number; images: PictureImage[] } | null = null;

function rememberImages(
	id: string,
	documentsAt: number,
	images: PictureImage[],
): void {
	if (id === AUTOSAVE_ID) autosaved = { documentsAt, images };
}

/** why: the places are indexes into the stored list, so the order counts too. */
const sameImages = (a: PictureImage[], b: PictureImage[]): boolean =>
	a.length === b.length &&
	a.every((image, i) => {
		const other = b[i];
		return (
			image === other ||
			(image.data === other?.data &&
				image.type === other.type &&
				image.name === other.name)
		);
	});

const imagesOf = (documents: SavedDocuments): PictureImage[] =>
	documents.map.pictures?.images ?? [];

async function putDocuments(
	db: SaveDatabase,
	id: string,
	documents: SavedDocuments,
	storedAt: number | undefined,
): Promise<void> {
	const { map } = documents;
	await db.documents.put({
		id,
		...documents,
		map: map.pictures
			? { ...map, pictures: { ...map.pictures, images: [] } }
			: map,
	});

	const images = imagesOf(documents);
	if (
		id === AUTOSAVE_ID &&
		autosaved &&
		autosaved.documentsAt === storedAt &&
		sameImages(autosaved.images, images)
	) {
		return;
	}
	if (images.length > 0) await db.pictures.put({ id, images });
	else await db.pictures.delete(id);
}

/** why: a railway whose pictures are gone still opens, without them. */
function withImages(
	documents: DocumentsRecord,
	images: PictureImage[] | undefined,
): DocumentsRecord {
	const { map } = documents;
	// why: a damaged record can hold no map at all, and the caller's parser is what says so.
	if (!map?.pictures) return documents;
	return {
		...documents,
		map: images
			? { ...map, pictures: { ...map.pictures, images } }
			: withoutPictures(map),
	};
}

type SaveDetails = Pick<SaveRecord, "id" | "name" | "createdAt" | "updatedAt">;

async function putSave(
	db: SaveDatabase,
	details: SaveDetails,
	existing: SaveRecord | undefined,
	{ mode, operate, documents }: SaveContents,
): Promise<number> {
	const { id } = details;
	const stored = existing?.documentsAt ?? 0;
	// why: always later than the last stamp, so two tabs saving in one millisecond still differ.
	const documentsAt = documents
		? Math.max(details.updatedAt, stored + 1)
		: stored;
	if (documents) {
		await putDocuments(db, id, documents, existing?.documentsAt);
	}
	await db.saves.put({
		...details,
		createdAt: existing?.createdAt ?? details.createdAt,
		mode,
		documentsAt,
	});
	if (operate) await db.operate.put({ id, documentsAt, snapshot: operate });
	else await db.operate.delete(id);
	return documentsAt;
}

/**
 * why: `capture` is given the stamp of the stored documents, or null when
 * there are none, and decides whether to replace them. It runs inside the
 * transaction, so no other tab can get in between. Resolves to the stamp now
 * stored, or null when there is no IndexedDB.
 */
export async function writeSave(
	id: string,
	name: string,
	capture: (storedDocumentsAt: number | null) => SaveContents,
): Promise<number | null> {
	const db = getDatabase();
	if (!db) return null;
	const tables = [db.saves, db.documents, db.operate, db.pictures];
	const written = await db.transaction("rw", tables, async () => {
		const existing = await db.saves.get(id);
		const contents = capture(existing?.documentsAt ?? null);
		const now = Date.now();
		const documentsAt = await putSave(
			db,
			{ id, name, createdAt: now, updatedAt: now },
			existing,
			contents,
		);
		return { documentsAt, documents: contents.documents };
	});
	const { documentsAt, documents } = written;
	// why: only once the transaction has held, as one that fails has stored nothing.
	if (documents) rememberImages(id, documentsAt, imagesOf(documents));
	return documentsAt;
}

/**
 * why: checked on every read rather than once in a Dexie upgrade, because a
 * tab still running an older build, or a rollback, writes here again later.
 * The newer of the two is the user's latest work.
 */
async function adoptLegacySession(db: SaveDatabase, id: string): Promise<void> {
	const stored = await db.sessions.get(id);
	if (!stored) return;
	await db.sessions.delete(id);
	const legacy = readLegacySession(stored);
	const existing = await db.saves.get(id);
	if (!legacy || (existing && existing.updatedAt >= legacy.updatedAt)) return;
	const { state, ...details } = legacy;
	await putSave(db, { id, ...details }, existing, state);
}

export async function readSave(id: string): Promise<StoredSave | null> {
	const db = getDatabase();
	if (!db) return null;
	const tables = [db.sessions, db.saves, db.documents, db.operate, db.pictures];
	return db.transaction("rw", tables, async () => {
		await adoptLegacySession(db, id);
		const save = await db.saves.get(id);
		if (!save) return null;
		const documents = await db.documents.get(id);
		const images = (await db.pictures.get(id))?.images;
		const session = await db.operate.get(id);
		const { mode, updatedAt, documentsAt } = save;
		// why: a session is only good on the railway and timetable it was run on.
		const operate =
			session?.documentsAt === documentsAt ? session.snapshot : null;
		rememberImages(id, documentsAt, images ?? []);
		return {
			savedAt: updatedAt,
			documentsAt,
			state: {
				...(documents && withImages(documents, images)),
				mode,
				operate,
			},
		};
	});
}

/** why: without the railway or the session, so a list of saves stays cheap to read. */
export async function listSaves(): Promise<SaveRecord[]> {
	const db = getDatabase();
	if (!db) return [];
	return db.saves.orderBy("updatedAt").reverse().toArray();
}

/** why: the dates stay, because the work saved under the name is no newer. */
export async function renameSave(id: string, name: string): Promise<void> {
	const renamed = await getDatabase()?.saves.update(id, { name });
	if (!renamed) throw new Error("That save is no longer there.");
}

export async function deleteSave(id: string): Promise<void> {
	const db = getDatabase();
	if (!db) return;
	const tables = [db.saves, db.documents, db.operate, db.pictures];
	await db.transaction("rw", tables, async () => {
		for (const table of tables) await table.delete(id);
	});
}
