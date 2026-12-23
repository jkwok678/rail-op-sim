import {
	applyViewChanges,
	type Cell,
	type EngineSnapshot,
	type LogLine,
	type RouteKind,
	type SimView,
	type SimViewChanges,
	type TrainTimetableRow,
} from "@rail-op-sim/shared";
import { create } from "zustand";

/**
 * why: the simulation runs in a worker. This holds only its latest view, the
 * log, and the panel's own gesture state.
 */

/** why: oldest lines are dropped past this, so a long session stays light. */
const LOG_LIMIT = 2000;

/** why: a sequence number, so a list can key a line that has no id of its own. */
export type NumberedLogLine = LogLine & { seq: number };

export type SessionStatus = "idle" | "loading" | "ready" | "error";

export interface TrainMenuState {
	trainId: number;
	screenX: number;
	screenY: number;
}

export type TrainDialogKind =
	| "skipActions"
	| "becomeNewService"
	| "setReminder"
	| "removeTrain";

export interface TrainDialogState {
	kind: TrainDialogKind;
	trainId: number;
}

/** why: a cancel refused for a train too close, which the signaller may send again as a lock. */
export interface LockPrompt {
	at: Cell;
	/** why: the clock stops for the question, and only runs on after it if it was running before. */
	clockWasRunning: boolean;
}

export interface OperateState {
	status: SessionStatus;
	error: string | null;
	view: SimView | null;
	log: NumberedLogLine[];
	/** why: static per working, and only resent when that working changes. */
	timetables: Record<number, TrainTimetableRow[]>;
	routeKind: RouteKind;
	cancelArmed: boolean;
	/** why: calling-on (§5.13) is a one-click mode, not a route kind. */
	callOnArmed: boolean;
	routeStart: Cell | null;
	routeVia: Cell[];
	trainMenu: TrainMenuState | null;
	trainDialog: TrainDialogState | null;
	lockPrompt: LockPrompt | null;
	/** why: the last refusal stays up until the next action, so a miss is not silent. */
	notice: string | null;
	showSummary: boolean;
	showLog: boolean;
	showActionsDue: boolean;
	/** why: the latest state the engine sent, which autosave stores so a reload can resume the session. */
	snapshot: EngineSnapshot | null;

	setSnapshot: (snapshot: EngineSnapshot) => void;
	setStatus: (status: SessionStatus, error?: string | null) => void;
	setView: (view: SimView) => void;
	applyChanges: (changes: SimViewChanges) => void;
	appendLog: (lines: LogLine[]) => void;
	mergeTimetables: (rows: Record<number, TrainTimetableRow[]>) => void;
	setRouteKind: (kind: RouteKind) => void;
	setCancelArmed: (armed: boolean) => void;
	setCallOnArmed: (armed: boolean) => void;
	setRouteStart: (cell: Cell | null) => void;
	addRouteVia: (cell: Cell) => void;
	openTrainMenu: (trainId: number, screenX: number, screenY: number) => void;
	closeTrainMenu: () => void;
	openTrainDialog: (kind: TrainDialogKind, trainId: number) => void;
	closeTrainDialog: () => void;
	openLockPrompt: (prompt: LockPrompt) => void;
	closeLockPrompt: () => void;
	setNotice: (notice: string | null) => void;
	toggleSummary: () => void;
	toggleLog: () => void;
	toggleActionsDue: () => void;
	reset: () => void;
}

type OperateData = {
	[K in keyof OperateState as OperateState[K] extends (
		...args: never[]
	) => unknown
		? never
		: K]: OperateState[K];
};

const initial: OperateData = {
	status: "idle",
	error: null,
	view: null,
	log: [],
	timetables: {},
	routeKind: "preferred",
	cancelArmed: false,
	callOnArmed: false,
	routeStart: null,
	routeVia: [],
	trainMenu: null,
	trainDialog: null,
	lockPrompt: null,
	notice: null,
	showSummary: false,
	showLog: true,
	showActionsDue: true,
	snapshot: null,
};

/** why: a menu, dialog or timetable of a train that has left goes with it. */
function withView(s: OperateState, view: SimView): Partial<OperateState> {
	const callOnArmed =
		s.callOnArmed && (view.trains ?? []).some((t) => t.callingOnAllowed);
	const live = new Set((view.trains ?? []).map((t) => t.id));
	const trainMenu =
		s.trainMenu && !live.has(s.trainMenu.trainId) ? null : s.trainMenu;
	const trainDialog =
		s.trainDialog && !live.has(s.trainDialog.trainId) ? null : s.trainDialog;
	// why: rows of trains that have left would otherwise stay in the tooltip forever.
	const ids = Object.keys(s.timetables);
	if (ids.length === 0 || ids.every((id) => live.has(Number(id)))) {
		return { view, callOnArmed, trainMenu, trainDialog };
	}
	const timetables: Record<number, TrainTimetableRow[]> = Object.fromEntries(
		Object.entries(s.timetables).filter(([id]) => live.has(Number(id))),
	);
	return { view, callOnArmed, timetables, trainMenu, trainDialog };
}

export const useOperateStore = create<OperateState>((set) => ({
	...initial,
	setStatus: (status, error = null) => set({ status, error }),
	setSnapshot: (snapshot) => set({ snapshot }),
	setView: (view) => set((s) => withView(s, view)),
	applyChanges: (changes) =>
		// why: changes to a view that was never received describe nothing.
		set((s) => (s.view ? withView(s, applyViewChanges(s.view, changes)) : s)),
	mergeTimetables: (rows) =>
		set((s) => ({ timetables: { ...s.timetables, ...rows } })),
	appendLog: (lines) =>
		set((s) => {
			const first = (s.log[s.log.length - 1]?.seq ?? 0) + 1;
			const numbered = lines.map((line, i) => ({ ...line, seq: first + i }));
			return { log: [...s.log, ...numbered].slice(-LOG_LIMIT) };
		}),
	setRouteKind: (routeKind) =>
		set({
			routeKind,
			routeStart: null,
			routeVia: [],
			cancelArmed: false,
			callOnArmed: false,
			trainMenu: null,
		}),
	setCancelArmed: (cancelArmed) =>
		set({
			cancelArmed,
			callOnArmed: false,
			routeStart: null,
			routeVia: [],
			trainMenu: null,
		}),
	setCallOnArmed: (callOnArmed) =>
		set({
			callOnArmed,
			cancelArmed: false,
			routeStart: null,
			routeVia: [],
			trainMenu: null,
		}),
	setRouteStart: (routeStart) =>
		set({ routeStart, routeVia: [], callOnArmed: false, trainMenu: null }),
	addRouteVia: (cell) => set((s) => ({ routeVia: [...s.routeVia, cell] })),
	openTrainMenu: (trainId, screenX, screenY) =>
		set({ trainMenu: { trainId, screenX, screenY } }),
	closeTrainMenu: () => set({ trainMenu: null }),
	openTrainDialog: (kind, trainId) =>
		set({ trainMenu: null, trainDialog: { kind, trainId } }),
	closeTrainDialog: () => set({ trainDialog: null }),
	openLockPrompt: (lockPrompt) => set({ trainMenu: null, lockPrompt }),
	closeLockPrompt: () => set({ lockPrompt: null }),
	setNotice: (notice) => set({ notice }),
	toggleSummary: () => set((s) => ({ showSummary: !s.showSummary })),
	toggleLog: () => set((s) => ({ showLog: !s.showLog })),
	toggleActionsDue: () => set((s) => ({ showActionsDue: !s.showActionsDue })),
	reset: () => set({ ...initial }),
}));
