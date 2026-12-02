/** why: entries close over the live objects, because links are object references; storing coordinates would mint new objects and leave other holders pointing at the dead ones. The journal is in-memory only, so the closures are never serialized. */
export interface EffectEntry {
	/** why: names the primitive for debugging; never shown to the user. */
	readonly kind: string;
	undo(): void;
	redo(): void;
}

let entries: EffectEntry[] | null = null;
let suspended = false;

/** why: throws when a window is already open; nesting would merge two edits into one undo step. */
export function beginRecording(): void {
	if (entries !== null) {
		throw new Error(
			"effect-journal: recording already in progress — windows cannot nest",
		);
	}
	entries = [];
}

/** why: oldest first, the order they were recorded. */
export function endRecording(): EffectEntry[] {
	const recorded = entries ?? [];
	entries = null;
	return recorded;
}

export function isRecording(): boolean {
	return entries !== null && !suspended;
}

/** why: a no-op outside an undoable edit, so instrumenting a primitive is one check on the common path. */
export function record(kind: string, undo: () => void, redo: () => void): void {
	if (entries === null || suspended) return;
	entries.push({ kind, undo, redo });
}

/** why: a setter for the wrong kind, or a set of the current value, must not land on the journal. */
export function recordField<T>(
	kind: string,
	prev: T,
	next: T,
	set: (value: T) => void,
): void {
	if (entries === null || suspended || Object.is(prev, next)) return;
	entries.push({
		kind,
		undo: () => set(prev),
		redo: () => set(next),
	});
}

/** why: replay goes through the same instrumented primitives, so an undo would otherwise record its own inverse. */
function withoutRecording(fn: () => void): void {
	const wasSuspended = suspended;
	suspended = true;
	try {
		fn();
	} finally {
		suspended = wasSuspended;
	}
}

/** why: the slice of Map_ replay needs, so this module does not import the map. */
interface ReplayTarget {
	deferPreferredDirectionRevalidation(fn: () => void): void;
	makeTrackList(): void;
}

/** why: newest first, inside one deferred revalidation, so a prune during restore cannot delete preferred directions later entries put back. */
export function undoEntries(map: ReplayTarget, recorded: EffectEntry[]): void {
	withoutRecording(() => {
		map.deferPreferredDirectionRevalidation(() => {
			for (const entry of [...recorded].reverse()) entry.undo();
		});
		// why: trackList is a derived cache and goes stale on every add or delete.
		map.makeTrackList();
	});
}

export function redoEntries(map: ReplayTarget, recorded: EffectEntry[]): void {
	withoutRecording(() => {
		map.deferPreferredDirectionRevalidation(() => {
			for (const entry of recorded) entry.redo();
		});
		map.makeTrackList();
	});
}
