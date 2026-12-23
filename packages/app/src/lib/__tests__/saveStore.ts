import Dexie from "dexie";

const NAME = "rail-op-sim";

/** Opens the database as a build before version 2 did, when `sessions` held everything. */
export function openOldBuild(): Dexie {
	const db = new Dexie(NAME);
	db.version(1).stores({ sessions: "id, updatedAt" });
	return db;
}

/** Opens the database as a build of version 2 did, before pictures had a table. */
export function openVersion2(): Dexie {
	const db = openOldBuild();
	db.version(2).stores({
		saves: "id, updatedAt",
		documents: "id",
		operate: "id",
	});
	return db;
}

/** Starts a test from no database at all, so the version 1 tables can be made first. */
export const deleteDatabase = (): Promise<void> => Dexie.delete(NAME);

type Part = "sessions" | "saves" | "documents" | "operate" | "pictures";

/** Runs `use` on a connection that takes the tables as it finds them. */
async function withDatabase<T>(use: (db: Dexie) => Promise<T>): Promise<T> {
	const db = await new Dexie(NAME).open();
	try {
		return await use(db);
	} finally {
		db.close();
	}
}

export const storedRow = (part: Part, id: string): Promise<unknown> =>
	withDatabase((db) => db.table(part).get(id));

/** Changes a stored row behind the app's back. */
export const alterRow = (
	part: Part,
	id: string,
	changes: Record<string, unknown>,
): Promise<number> => withDatabase((db) => db.table(part).update(id, changes));
