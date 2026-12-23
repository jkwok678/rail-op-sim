import {
	entriesOf,
	type PlacedEntry,
	type Service,
	type Timetable,
} from "@rail-op-sim/shared";
import {
	isSelected,
	selectionOf,
	type TimetableSelection,
} from "#/lib/timetableSelection";

/** why: the same depth as the railway's own history. */
const HISTORY_LIMIT = 100;

export interface TimetableHistory {
	/** why: whole timetables, oldest first. An edit replaces only what it touches, so the rest is shared between them. */
	past: readonly Timetable[];
	future: readonly Timetable[];
	/** why: the field being typed in. Fields save on every keystroke, and one visit to a field should be one step. */
	openField: string | null;
}

export const EMPTY_HISTORY: TimetableHistory = {
	past: [],
	future: [],
	openField: null,
};

interface Change {
	path: string;
	/** why: a list or a whole object coming or going is a deliberate edit of its own, never part of typing. */
	typed: boolean;
}

const isObject = (value: unknown): value is object =>
	typeof value === "object" && value !== null;

function changesBetween(before: unknown, after: unknown, path = ""): Change[] {
	if (before === after) return [];
	if (!isObject(before) || !isObject(after)) {
		return [{ path, typed: !isObject(before) && !isObject(after) }];
	}
	const old = new Map<string, unknown>(Object.entries(before));
	const now = new Map<string, unknown>(Object.entries(after));
	return [...new Set([...old.keys(), ...now.keys()])].flatMap((key) =>
		changesBetween(old.get(key), now.get(key), `${path}/${key}`),
	);
}

export function recordEdit(
	history: TimetableHistory,
	before: Timetable,
	after: Timetable,
): TimetableHistory {
	const changes = changesBetween(before, after);
	const [first] = changes;
	if (!first) return history;
	const field = changes.length === 1 && first.typed ? first.path : null;
	const start = history.past.at(-1);
	if (field !== null && field === history.openField && start) {
		// why: typing back to where the field began leaves nothing to undo.
		return changesBetween(start, after).length === 0
			? { past: history.past.slice(0, -1), future: [], openField: null }
			: history;
	}
	return {
		past: [...history.past, before].slice(-HISTORY_LIMIT),
		future: [],
		openField: field,
	};
}

export interface HistoryStep {
	timetable: Timetable;
	history: TimetableHistory;
}

export function stepBack(
	{ past, future }: TimetableHistory,
	present: Timetable,
): HistoryStep | null {
	const timetable = past.at(-1);
	if (!timetable) return null;
	return {
		timetable,
		history: {
			past: past.slice(0, -1),
			future: [present, ...future],
			openField: null,
		},
	};
}

export function stepForward(
	{ past, future }: TimetableHistory,
	present: Timetable,
): HistoryStep | null {
	const [timetable, ...rest] = future;
	if (!timetable) return null;
	return {
		timetable,
		history: { past: [...past, present], future: rest, openField: null },
	};
}

/** why: an unedited item is found wherever it went, and an edited one keeps its place. */
function placeAfter<T>(
	from: readonly T[],
	to: readonly T[],
	index: number | null,
): number | null {
	const item = index === null ? undefined : from[index];
	if (item === undefined) return null;
	if (index !== null && to[index] === item) return index;
	const at = to.indexOf(item);
	if (at >= 0) return at;
	return from.length === to.length ? index : null;
}

/** why: a service keeps its object until it is edited. A comment gets a new one whenever its place changes, so it goes by its text. */
const identityOf = (entry: PlacedEntry | undefined): Service | string | null =>
	entry === undefined
		? null
		: entry.kind === "service"
			? entry.service
			: entry.text;

const textsOf = ({ comments = [] }: Timetable): string[] =>
	comments.map(({ text }) => text);

/** why: the one above, as a cut leaves it, so a paste after undoing a paste goes back to the same place. */
function selectionAfterRemoval(
	after: readonly PlacedEntry[],
	changed: number,
	kept: TimetableSelection,
	hadSelection: boolean,
): TimetableSelection {
	if (!hadSelection || after.some((entry) => isSelected(entry, kept))) {
		return kept;
	}
	const at = changed < 0 ? after.length : changed;
	return selectionOf(after[Math.max(0, at - 1)]);
}

const serviceIn = (
	{ services }: Timetable,
	ref: string | null,
): Service | undefined => services.find((service) => service.ref === ref);

/** why: the step may be in an entry that is off screen, so the editor goes to it, or the user cannot see what changed. */
export function selectionAfter(
	from: Timetable,
	to: Timetable,
	{
		selectedServiceRef,
		selectedCommentIndex,
		selectedActionIndex,
	}: TimetableSelection,
): TimetableSelection {
	const before = entriesOf(from);
	const after = entriesOf(to);
	const kept = {
		selectedServiceRef,
		selectedCommentIndex: placeAfter(
			textsOf(from),
			textsOf(to),
			selectedCommentIndex,
		),
		selectedActionIndex,
	};
	const grown = after.length - before.length;
	const changed = after.findIndex(
		(entry, i) => identityOf(entry) !== identityOf(before[i]),
	);
	if (grown < 0) {
		const hadSelection =
			selectedServiceRef !== null || selectedCommentIndex !== null;
		return selectionAfterRemoval(after, changed, kept, hadSelection);
	}
	const chosen = serviceIn(from, selectedServiceRef);
	const chosenNow = serviceIn(to, selectedServiceRef);
	// why: expanding repeats changes linked services too, and the first of them may not be the one the author chose.
	if (chosen && chosenNow && chosen !== chosenNow) {
		return {
			...kept,
			selectedActionIndex: placeAfter(
				chosen.actions,
				chosenNow.actions,
				selectedActionIndex,
			),
		};
	}
	const target = after[changed];
	if (!target) return kept;
	const known = new Set(before.map(identityOf));
	// why: after a move, the first difference may be the neighbour that was passed, not the entry that moved.
	if (grown === 0 && after.every((entry) => known.has(identityOf(entry)))) {
		return kept;
	}
	const source = grown === 0 ? before[changed] : undefined;
	const sameService =
		target.kind === "service" &&
		source?.kind === "service" &&
		source.service.ref === selectedServiceRef;
	return {
		...selectionOf(target),
		selectedActionIndex: sameService
			? placeAfter(
					source.service.actions,
					target.service.actions,
					selectedActionIndex,
				)
			: null,
	};
}
