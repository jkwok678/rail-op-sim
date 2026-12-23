import {
	type Action,
	applyPatch,
	createDefaultTrainSpec,
	createEmptyTimetable,
	createsTrain,
	expandRepeats,
	insertServiceBelow,
	type Map as Map_,
	moveService,
	type Patch,
	type Service,
	type ServiceOrder,
	type ServiceRef,
	type SimTime,
	servicesInOrder,
	shiftService,
	type Timetable,
	type TimetableIssue,
	validateTimetable,
} from "@rail-op-sim/shared";
import { create } from "zustand";
import { debugLog } from "#/lib/debugLogger";
import {
	EMPTY_HISTORY,
	type HistoryStep,
	recordEdit,
	selectionAfter,
	stepBack,
	stepForward,
	type TimetableHistory,
} from "#/lib/timetableHistory";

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

export interface TimetableState {
	timetable: Timetable;
	selectedServiceRef: ServiceRef | null;
	selectedActionIndex: number | null;
	issues: TimetableIssue[];
	/**
	 * why: the placement controller checks this before tool dispatch, so
	 * "pick on map" needs no tool of its own.
	 */
	pendingCellPick: PendingCellPick | null;
	loadError: string | null;
	history: TimetableHistory;
	/** why: outside the history and kept through a load, so a service can be carried from one timetable to another. */
	copiedService: Service | null;
	/** why: only how the list is shown. The stored order decides which waiting train comes on first, so sorting must not touch it. */
	serviceOrder: ServiceOrder;

	selectService: (ref: ServiceRef | null) => void;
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
	insertService: (service: Service, map: Map_ | null) => ServiceRef;
	cutService: (map: Map_ | null) => void;
	copyService: () => void;
	pasteService: (map: Map_ | null) => void;
	moveService: (direction: -1 | 1, map: Map_ | null) => void;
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

	return {
		timetable: createEmptyTimetable(),
		selectedServiceRef: null,
		selectedActionIndex: null,
		issues: [],
		pendingCellPick: null,
		loadError: null,
		history: EMPTY_HISTORY,
		copiedService: null,
		serviceOrder: "timetable",

		selectService: (ref) => {
			set({
				selectedServiceRef: ref,
				// why: the action index belongs to the service being left.
				selectedActionIndex: null,
				pendingCellPick: null,
			});
		},
		selectAction: (index) => set({ selectedActionIndex: index }),

		addService: (map, ref) => {
			const newRef = ref ?? nextServiceRef(get().timetable);
			commit(map, (timetable) => ({
				...timetable,
				services: [...timetable.services, { ref: newRef, actions: [] }],
			}));
			set({ selectedServiceRef: newRef, selectedActionIndex: null });
			debugLog("store", `timetable addService: ${newRef}`);
			return newRef;
		},

		removeService: (ref, map, at) => {
			const { services } = get().timetable;
			const index = at ?? services.findIndex((s) => s.ref === ref);
			commit(map, (timetable) => ({
				...timetable,
				services: timetable.services.filter((_, i) => i !== index),
			}));
			// why: deleting some other service must not throw the user out of the one they are editing.
			set((state) =>
				state.selectedServiceRef === ref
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

		insertService: (service, map) => {
			const { timetable, selectedServiceRef } = get();
			const added = insertServiceBelow(timetable, selectedServiceRef, service);
			commit(map, () => added.timetable);
			get().selectService(added.ref);
			debugLog("store", `timetable insertService: ${added.ref}`);
			return added.ref;
		},

		cutService: (map) => {
			const { timetable, selectedServiceRef } = get();
			const at = timetable.services.findIndex(
				(s) => s.ref === selectedServiceRef,
			);
			const service = timetable.services[at];
			if (!service) return;
			set({ copiedService: service });
			get().removeService(service.ref, map, at);
			// why: the one stored above, even in a sorted list, so that pasting straight away puts it back.
			const above = get().timetable.services[Math.max(0, at - 1)];
			get().selectService(above?.ref ?? null);
		},

		copyService: () => {
			const { timetable, selectedServiceRef } = get();
			const service = timetable.services.find(
				(s) => s.ref === selectedServiceRef,
			);
			if (service) set({ copiedService: service });
		},

		pasteService: (map) => {
			const { copiedService, insertService } = get();
			if (copiedService) insertService(copiedService, map);
		},

		moveService: (direction, map) => {
			const ref = get().selectedServiceRef;
			if (ref === null) return;
			commit(map, (timetable) => moveService(timetable, ref, direction));
		},

		setServiceOrder: (order) => set({ serviceOrder: order }),

		keepServiceOrder: (map) => {
			const { serviceOrder } = get();
			commit(map, (timetable) => ({
				...timetable,
				services: servicesInOrder(timetable.services, serviceOrder).map(
					({ service }) => service,
				),
			}));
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
			set((state) =>
				state.selectedActionIndex === index
					? { selectedActionIndex: null }
					: {},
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
			// why: follow the action just moved, not the row it vacated.
			set((state) =>
				state.selectedActionIndex === from ? { selectedActionIndex: to } : {},
			);
		},

		setStartTime: (startTime, map) => {
			commit(map, (timetable) => ({ ...timetable, startTime }));
		},

		setTitle: (title, map) => {
			commit(map, (timetable) => ({ ...timetable, title }));
		},

		replaceTimetable: (timetable, map) => {
			set({
				timetable,
				issues: validateTimetable(timetable, map),
				selectedServiceRef: timetable.services[0]?.ref ?? null,
				selectedActionIndex: null,
				pendingCellPick: null,
				loadError: null,
				history: EMPTY_HISTORY,
				serviceOrder: "timetable",
			});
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
