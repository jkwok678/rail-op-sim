import {
	type Action,
	applyPatch,
	createDefaultTrainSpec,
	createEmptyTimetable,
	createsTrain,
	entriesInOrder,
	entriesOf,
	expandRepeats,
	insertEntryBelow,
	type Map as Map_,
	moveEntry,
	type Patch,
	type PlacedEntry,
	type Service,
	type ServiceOrder,
	type ServiceRef,
	type SimTime,
	shiftService,
	type Timetable,
	type TimetableEntry,
	type TimetableIssue,
	validateTimetable,
	withEntries,
} from "@rail-op-sim/shared";
import { create } from "zustand";
import { debugLog } from "#/lib/debugLogger";
import {
	actionPlaceAfter,
	EMPTY_HISTORY,
	type HistoryStep,
	recordEdit,
	selectionAfter,
	stepBack,
	stepForward,
	type TimetableHistory,
} from "#/lib/timetableHistory";
import {
	isSelected,
	selectionOf,
	type TimetableSelection,
} from "#/lib/timetableSelection";

/**
 * why: its own store. The map store places things; this is the document laid
 * over it. Every mutator re-validates here, so three panels cannot compute
 * the issue list three different ways.
 */

export interface PendingCellPick {
	serviceRef: ServiceRef;
	actionIndex: number;
	field: "rear" | "front" | "exit";
	/** why: which `finishExit` exit to replace. Past the end appends. Ignored for rear and front. */
	exitIndex?: number | undefined;
}

export interface TimetableState extends TimetableSelection {
	timetable: Timetable;
	issues: TimetableIssue[];
	/**
	 * why: the placement controller checks this before tool dispatch, so
	 * "pick on map" needs no tool of its own.
	 */
	pendingCellPick: PendingCellPick | null;
	loadError: string | null;
	history: TimetableHistory;
	/** why: every edit replaces the timetable, so only this tells another timetable from a later state of the same one. */
	loadCount: number;
	/** why: outside the history and kept through a load, so an entry can be carried from one timetable to another. */
	copiedEntry: TimetableEntry | null;
	/** why: only how the list is shown. The stored order decides which waiting train comes on first, so sorting must not touch it. */
	serviceOrder: ServiceOrder;

	/** why: the action comes along, so that one never lands in the service chosen before. A service that is gone changes nothing, as a list made earlier can still name it. */
	selectService: (ref: ServiceRef | null, actionIndex?: number | null) => void;
	selectComment: (at: number) => void;
	selectAction: (index: number | null) => void;

	addService: (map: Map_ | null, ref?: ServiceRef) => ServiceRef;
	/** why: a loaded timetable can hold two services with one headcode, so `at` says which of them to remove. */
	removeService: (ref: ServiceRef, map: Map_ | null, at?: number) => void;
	updateService: (
		ref: ServiceRef,
		patch: Patch<Omit<Service, "actions">>,
		map: Map_ | null,
	) => void;
	/** why: gives back the time that stopped the shift, or null once it is done, so the editor can name it. */
	shiftService: (
		ref: ServiceRef,
		seconds: number,
		map: Map_ | null,
	) => SimTime | null;

	expandRepeats: (ref: ServiceRef, map: Map_ | null) => void;

	/** why: every tool that makes a service comes through here, so all of them place it, name it and select it alike. */
	insertService: (service: Service, map: Map_ | null) => void;
	addComment: (map: Map_ | null) => void;
	updateComment: (at: number, text: string, map: Map_ | null) => void;
	removeComment: (at: number, map: Map_ | null) => void;
	cutEntry: (map: Map_ | null) => void;
	copyEntry: () => void;
	pasteEntry: (map: Map_ | null) => void;
	moveEntry: (direction: -1 | 1, map: Map_ | null) => void;
	setServiceOrder: (order: ServiceOrder) => void;
	keepServiceOrder: (map: Map_ | null) => void;

	addAction: (
		ref: ServiceRef,
		action: Action,
		map: Map_ | null,
		index?: number,
	) => void;
	updateAction: (
		ref: ServiceRef,
		index: number,
		action: Action,
		map: Map_ | null,
	) => void;
	removeAction: (ref: ServiceRef, index: number, map: Map_ | null) => void;
	moveAction: (
		ref: ServiceRef,
		from: number,
		to: number,
		map: Map_ | null,
	) => void;

	setStartTime: (startTime: number, map: Map_ | null) => void;
	setTitle: (title: string, map: Map_ | null) => void;
	replaceTimetable: (timetable: Timetable, map: Map_ | null) => void;
	undo: (map: Map_ | null) => void;
	redo: (map: Map_ | null) => void;
	/** why: leaving a field ends its step, so coming back to it later starts another. */
	endFieldEdit: () => void;
	/** why: the map changed, so the issues must be recomputed without touching the timetable. */
	revalidate: (map: Map_ | null) => void;

	beginCellPick: (pick: PendingCellPick) => void;
	cancelCellPick: () => void;
	completeCellPick: (
		cell: { gx: number; gy: number },
		map: Map_ | null,
	) => void;

	setLoadError: (message: string | null) => void;
}

/** why: counts up from 1A01, the way a working timetable numbers its trains. */
function nextServiceRef(timetable: Timetable): ServiceRef {
	const taken = new Set(timetable.services.map((s) => s.ref));
	for (let n = 1; n < 1000; n++) {
		const ref = `1A${String(n).padStart(2, "0")}`;
		if (!taken.has(ref)) return ref;
	}
	return `1A${timetable.services.length}`;
}

/** why: in the same edit as the action, so that undo takes both away. */
function withTrainFor(action: Action, service: Service): Service {
	if (!createsTrain(action) || service.train) return service;
	return { ...service, train: createDefaultTrainSpec() };
}

/** why: the edit may take away the action the pick was for, or change it to a kind with no such cell. */
function pickAfter(
	pick: PendingCellPick | null,
	from: Timetable,
	to: Timetable,
): PendingCellPick | null {
	if (!pick) return null;
	const { serviceRef, actionIndex } = pick;
	const at = actionPlaceAfter(from, to, serviceRef, actionIndex);
	const kindAt = ({ services }: Timetable, index: number | null) =>
		index === null
			? undefined
			: services.find((s) => s.ref === serviceRef)?.actions[index]?.kind;
	const kind = kindAt(to, at);
	if (at === null || !kind || kind !== kindAt(from, actionIndex)) return null;
	return at === actionIndex ? pick : { ...pick, actionIndex: at };
}

export const useTimetableStore = create<TimetableState>((set, get) => {
	/** why: every mutator goes through here, so the issue list cannot describe a timetable that is gone. */
	const commit = (
		map: Map_ | null,
		change: (timetable: Timetable) => Timetable,
	): void => {
		set((state) => {
			const timetable = change(state.timetable);
			return {
				timetable,
				issues: validateTimetable(timetable, map),
				history: recordEdit(state.history, state.timetable, timetable),
				selectedActionIndex: actionPlaceAfter(
					state.timetable,
					timetable,
					state.selectedServiceRef,
					state.selectedActionIndex,
				),
				pendingCellPick: pickAfter(
					state.pendingCellPick,
					state.timetable,
					timetable,
				),
			};
		});
	};

	const goTo = (step: HistoryStep | null, map: Map_ | null): void => {
		if (!step) return;
		set((state) => ({
			...step,
			...selectionAfter(state.timetable, step.timetable, state),
			issues: validateTimetable(step.timetable, map),
			// why: the action the pick was for may be gone, or in another place.
			pendingCellPick: null,
		}));
	};

	/** why: only the first match, which is the one the editor shows, so renaming it separates two services loaded with one headcode. */
	const mapService = (
		timetable: Timetable,
		ref: ServiceRef,
		change: (service: Service) => Service,
	): Timetable => {
		const at = timetable.services.findIndex((s) => s.ref === ref);
		return {
			...timetable,
			services: timetable.services.map((service, i) =>
				i === at ? change(service) : service,
			),
		};
	};

	const selectedPlace = (entries: readonly PlacedEntry[]): number | null => {
		const at = entries.findIndex((entry) => isSelected(entry, get()));
		return at < 0 ? null : at;
	};

	const select = (entry: PlacedEntry | undefined): void =>
		set({ ...selectionOf(entry), pendingCellPick: null });

	const insertEntry = (entry: TimetableEntry, map: Map_ | null): void => {
		const { timetable } = get();
		const above = selectedPlace(entriesOf(timetable));
		const added = insertEntryBelow(timetable, above, entry);
		commit(map, () => added.timetable);
		select(entriesOf(added.timetable)[added.at]);
		debugLog("store", `timetable insert ${entry.kind} at ${added.at}`);
	};

	const removeEntry = (
		kind: TimetableEntry["kind"],
		at: number,
		map: Map_ | null,
	): void =>
		commit(map, (timetable) =>
			withEntries(
				timetable,
				entriesOf(timetable).filter((e) => e.kind !== kind || e.at !== at),
			),
		);

	return {
		timetable: createEmptyTimetable(),
		selectedServiceRef: null,
		selectedCommentIndex: null,
		selectedActionIndex: null,
		issues: [],
		pendingCellPick: null,
		loadError: null,
		history: EMPTY_HISTORY,
		loadCount: 0,
		copiedEntry: null,
		serviceOrder: "timetable",

		selectService: (ref, actionIndex = null) => {
			const service = get().timetable.services.find((s) => s.ref === ref);
			if (ref !== null && !service) return;
			const found = actionIndex !== null && service?.actions[actionIndex];
			set({
				selectedServiceRef: ref,
				selectedCommentIndex: null,
				selectedActionIndex: found ? actionIndex : null,
				pendingCellPick: null,
			});
		},
		selectComment: (at) => {
			set({
				selectedServiceRef: null,
				selectedCommentIndex: at,
				selectedActionIndex: null,
				pendingCellPick: null,
			});
		},
		selectAction: (index) => set({ selectedActionIndex: index }),

		addService: (map, ref) => {
			const newRef = ref ?? nextServiceRef(get().timetable);
			commit(map, (timetable) =>
				withEntries(timetable, [
					...entriesOf(timetable),
					{ kind: "service", service: { ref: newRef, actions: [] } },
				]),
			);
			get().selectService(newRef);
			debugLog("store", `timetable addService: ${newRef}`);
			return newRef;
		},

		removeService: (ref, map, at) => {
			const { services } = get().timetable;
			const shown = services.findIndex((s) => s.ref === ref);
			const index = at ?? shown;
			removeEntry("service", index, map);
			// why: deleting some other service must not throw the user out of the one they are editing, even when the two share a headcode.
			set((state) =>
				state.selectedServiceRef === ref && index === shown
					? { selectedServiceRef: null, selectedActionIndex: null }
					: {},
			);
			debugLog("store", `timetable removeService: ${ref}`);
		},

		updateService: (ref, patch, map) => {
			const renamed = patch.ref;
			// why: a service is found by its headcode, so two sharing one would be edited and deleted as one.
			if (
				renamed !== undefined &&
				renamed !== ref &&
				get().timetable.services.some((s) => s.ref === renamed)
			) {
				return;
			}
			commit(map, (timetable) =>
				mapService(timetable, ref, (service) => applyPatch(service, patch)),
			);
			// why: a rename moves the selection with the service being edited.
			if (renamed !== undefined && renamed !== ref) {
				set((state) =>
					state.selectedServiceRef === ref
						? { selectedServiceRef: renamed }
						: {},
				);
			}
		},

		insertService: (service, map) =>
			insertEntry({ kind: "service", service }, map),

		addComment: (map) => insertEntry({ kind: "comment", text: "" }, map),

		updateComment: (at, text, map) => {
			commit(map, (timetable) =>
				withEntries(
					timetable,
					entriesOf(timetable).map((entry) =>
						entry.kind === "comment" && entry.at === at
							? { ...entry, text }
							: entry,
					),
				),
			);
		},

		removeComment: (at, map) => {
			removeEntry("comment", at, map);
			set(({ selectedCommentIndex: selected }) => {
				if (selected === null || selected < at) return {};
				return { selectedCommentIndex: selected === at ? null : selected - 1 };
			});
			debugLog("store", `timetable removeComment: ${at}`);
		},

		cutEntry: (map) => {
			const entries = entriesOf(get().timetable);
			const at = selectedPlace(entries);
			const entry = at === null ? undefined : entries[at];
			if (at === null || !entry) return;
			set({ copiedEntry: entry });
			commit(map, (timetable) =>
				withEntries(
					timetable,
					entries.filter((_, i) => i !== at),
				),
			);
			// why: the one stored above, even in a sorted list, so that pasting straight away puts it back.
			select(entriesOf(get().timetable)[Math.max(0, at - 1)]);
		},

		copyEntry: () => {
			const entries = entriesOf(get().timetable);
			const at = selectedPlace(entries);
			const entry = at === null ? undefined : entries[at];
			if (entry) set({ copiedEntry: entry });
		},

		pasteEntry: (map) => {
			const { copiedEntry } = get();
			if (copiedEntry) insertEntry(copiedEntry, map);
		},

		moveEntry: (direction, map) => {
			const { timetable } = get();
			const from = selectedPlace(entriesOf(timetable));
			if (from === null) return;
			const moved = moveEntry(timetable, from, direction);
			if (moved === timetable) return;
			// why: passing a heading changes one number, which looks like typing, so without these a second move would join the first.
			get().endFieldEdit();
			commit(map, () => moved);
			get().endFieldEdit();
			const entry = entriesOf(moved)[from + direction];
			if (entry?.kind === "comment") set({ selectedCommentIndex: entry.at });
		},

		setServiceOrder: (order) => set({ serviceOrder: order }),

		keepServiceOrder: (map) => {
			const { serviceOrder } = get();
			commit(map, (timetable) =>
				withEntries(timetable, entriesInOrder(timetable, serviceOrder)),
			);
			set({ serviceOrder: "timetable" });
			debugLog("store", `timetable keepServiceOrder: ${serviceOrder}`);
		},

		shiftService: (ref, seconds, map) => {
			const service = get().timetable.services.find((s) => s.ref === ref);
			if (!service) return null;
			const result = shiftService(service, seconds);
			if (!result.ok) return result.time;
			// why: shifting a service with one time looks like typing in that field, so without these it would join the edit before or after it.
			get().endFieldEdit();
			commit(map, (timetable) =>
				mapService(timetable, ref, () => result.service),
			);
			get().endFieldEdit();
			debugLog("store", `timetable shiftService: ${ref} by ${seconds}s`);
			return null;
		},

		expandRepeats: (ref, map) => {
			commit(map, (timetable) => expandRepeats(timetable, ref));
			debugLog("store", `timetable expandRepeats: ${ref}`);
		},

		addAction: (ref, action, map, index) => {
			commit(map, (timetable) =>
				mapService(timetable, ref, (service) => {
					const at = index ?? service.actions.length;
					const actions = [...service.actions];
					actions.splice(Math.max(0, Math.min(at, actions.length)), 0, action);
					return { ...withTrainFor(action, service), actions };
				}),
			);
			debugLog("store", `timetable addAction: ${ref} ${action.kind}`);
		},

		updateAction: (ref, index, action, map) => {
			commit(map, (timetable) =>
				mapService(timetable, ref, (service) => ({
					...withTrainFor(action, service),
					actions: service.actions.map((a, i) => (i === index ? action : a)),
				})),
			);
		},

		removeAction: (ref, index, map) => {
			commit(map, (timetable) =>
				mapService(timetable, ref, (service) => ({
					...service,
					actions: service.actions.filter((_, i) => i !== index),
				})),
			);
		},

		moveAction: (ref, from, to, map) => {
			commit(map, (timetable) =>
				mapService(timetable, ref, (service) => {
					const actions = [...service.actions];
					if (from < 0 || from >= actions.length) return service;
					const target = Math.max(0, Math.min(to, actions.length - 1));
					const moved = actions.splice(from, 1);
					actions.splice(target, 0, ...moved);
					return { ...service, actions };
				}),
			);
		},

		setStartTime: (startTime, map) => {
			commit(map, (timetable) => ({ ...timetable, startTime }));
		},

		setTitle: (title, map) => {
			commit(map, (timetable) => ({ ...timetable, title }));
		},

		replaceTimetable: (timetable, map) => {
			set((state) => ({
				timetable,
				issues: validateTimetable(timetable, map),
				loadCount: state.loadCount + 1,
				selectedServiceRef: timetable.services[0]?.ref ?? null,
				selectedCommentIndex: null,
				selectedActionIndex: null,
				pendingCellPick: null,
				loadError: null,
				history: EMPTY_HISTORY,
				serviceOrder: "timetable",
			}));
			debugLog(
				"store",
				`timetable replaceTimetable: ${timetable.services.length} services`,
			);
		},

		undo: (map) => goTo(stepBack(get().history, get().timetable), map),
		redo: (map) => goTo(stepForward(get().history, get().timetable), map),

		endFieldEdit: () => {
			if (get().history.openField === null) return;
			set((state) => ({ history: { ...state.history, openField: null } }));
		},

		revalidate: (map) => {
			set((state) => ({ issues: validateTimetable(state.timetable, map) }));
		},

		beginCellPick: (pick) => {
			debugLog(
				"store",
				`timetable beginCellPick: ${pick.serviceRef}[${pick.actionIndex}].${pick.field}`,
			);
			set({ pendingCellPick: pick });
		},

		cancelCellPick: () => set({ pendingCellPick: null }),

		completeCellPick: (cell, map) => {
			const pick = get().pendingCellPick;
			if (!pick) return;
			commit(map, (timetable) =>
				mapService(timetable, pick.serviceRef, (service) => ({
					...service,
					actions: service.actions.map((action, i) =>
						i === pick.actionIndex ? fillCell(action, pick, cell) : action,
					),
				})),
			);
			set({ pendingCellPick: null });
			debugLog(
				"store",
				`timetable completeCellPick: (${cell.gx},${cell.gy}) into ${pick.field}`,
			);
		},

		setLoadError: (message) => set({ loadError: message }),
	};
});

/**
 * why: a mismatched kind is left untouched. The action changed under the
 * gesture, and writing a `rear` onto a stop would be worse than doing nothing.
 */
function fillCell(
	action: Action,
	pick: PendingCellPick,
	cell: { gx: number; gy: number },
): Action {
	if (pick.field === "rear" || pick.field === "front") {
		if (action.kind !== "startNew" && action.kind !== "startNewShuttle") {
			return action;
		}
		return { ...action, [pick.field]: cell };
	}
	if (action.kind !== "finishExit") return action;
	const exits = [...action.exits];
	const at = pick.exitIndex ?? exits.length;
	if (at >= exits.length) exits.push(cell);
	else exits[at] = cell;
	return { ...action, exits };
}
