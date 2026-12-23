import type { Service, ServiceRef, Timetable } from "@rail-op-sim/shared";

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

export interface TimetableSelection {
	selectedServiceRef: ServiceRef | null;
	selectedActionIndex: number | null;
}

/** why: an action keeps its identity when it moves, and its place when it is edited. */
function actionAfter(
	from: Service,
	to: Service,
	index: number | null,
): number | null {
	const action = index === null ? undefined : from.actions[index];
	if (!action) return null;
	const at = to.actions.indexOf(action);
	if (at >= 0) return at;
	return from.actions.length === to.actions.length ? index : null;
}

/** why: the one above, as a cut leaves it, so a paste after undoing a paste goes back to the same place. */
function selectionAfterRemoval(
	to: Timetable,
	changed: number,
	selection: TimetableSelection,
): TimetableSelection {
	const { selectedServiceRef: ref } = selection;
	if (ref === null || to.services.some((s) => s.ref === ref)) return selection;
	const at = changed < 0 ? to.services.length : changed;
	const above = to.services[Math.max(0, at - 1)];
	return { selectedServiceRef: above?.ref ?? null, selectedActionIndex: null };
}

/** why: the step may be in a service that is off screen, so the editor goes to it, or the user cannot see what changed. */
export function selectionAfter(
	from: Timetable,
	to: Timetable,
	{ selectedServiceRef, selectedActionIndex }: TimetableSelection,
): TimetableSelection {
	const selection = { selectedServiceRef, selectedActionIndex };
	const grown = to.services.length - from.services.length;
	const changed = to.services.findIndex((s, i) => s !== from.services[i]);
	if (grown < 0) return selectionAfterRemoval(to, changed, selection);
	const isChosen = (s: Service) => s.ref === selectedServiceRef;
	const chosen = from.services.find(isChosen);
	const chosenNow = to.services.find(isChosen);
	// why: expanding repeats changes linked services too, and the first of them may not be the one the author chose.
	if (chosen && chosenNow && chosen !== chosenNow) {
		return {
			selectedServiceRef,
			selectedActionIndex: actionAfter(chosen, chosenNow, selectedActionIndex),
		};
	}
	const target = to.services[changed];
	const before = new Set(from.services);
	// why: after a move, the first difference may be the neighbour that was passed, not the service that moved.
	if (!target || to.services.every((s) => before.has(s))) return selection;
	const source = grown === 0 ? from.services[changed] : undefined;
	return {
		selectedServiceRef: target.ref,
		selectedActionIndex:
			source?.ref === selectedServiceRef && source
				? actionAfter(source, target, selectedActionIndex)
				: null,
	};
}
