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

/** why: RailOS keeps ten warning lines. */
const WARNING_LIMIT = 10;

/** why: the on-screen text of one line RailOS sends to its warning lines, keyed by the log line it came from. */
export interface ScreenWarning {
	seq: number;
	text: string;
}

export type SessionStatus = "idle" | "loading" | "ready" | "error";

export interface TrainMenuState {
	trainId: number;
	screenX: number;
	screenY: number;
}

export type TrainDialogKind =
	| "skipActions"
	| "becomeNewService"
	| "setActionReminder"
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
	/** why: oldest first and at most ten, so a removed or pushed-out line does not come back. */
	warnings: ScreenWarning[];
	/** why: the warnings stopped the clock by being hovered, so leaving them is what starts it again. */
	clockHeldByWarnings: boolean;
	/** why: tracks a hover-triggered `run` until the worker refuses it or reports `running`, so a quick re-enter still re-pauses. */
	warningResume: "none" | "sent" | "acked";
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
	showNextIn: boolean;
	/** why: the latest state the engine sent, which autosave stores so a reload can resume the session. */
	snapshot: EngineSnapshot | null;

	setSnapshot: (snapshot: EngineSnapshot) => void;
	setStatus: (status: SessionStatus, error?: string | null) => void;
	setView: (view: SimView) => void;
	applyChanges: (changes: SimViewChanges) => void;
	/** why: lines `replayed` from a saved session are logged but not shown as warnings, so a resume is quiet. */
	appendLog: (lines: LogLine[], replayed?: boolean) => void;
	removeWarning: (seq: number) => void;
	setClockHeldByWarnings: (held: boolean) => void;
	setWarningResume: (state: "none" | "sent" | "acked") => void;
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
	toggleNextIn: () => void;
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
	warnings: [],
	clockHeldByWarnings: false,
	warningResume: "none",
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
	showNextIn: true,
	snapshot: null,
};

/** why: a menu, dialog or timetable of a train that has left goes with it. */
function withView(s: OperateState, view: SimView): Partial<OperateState> {
	const callOnArmed =
		s.callOnArmed && (view.trains ?? []).some((t) => t.callingOnAllowed);
	const warningResume =
		s.warningResume === "acked" && view.run === "running"
			? "none"
			: s.warningResume;
	const live = new Set((view.trains ?? []).map((t) => t.id));
	// why: a message takes the menu away, as the engine refuses every order until it is closed.
	const trainMenu =
		s.trainMenu && !view.message && live.has(s.trainMenu.trainId)
			? s.trainMenu
			: null;
	const trainDialog =
		s.trainDialog && !live.has(s.trainDialog.trainId) ? null : s.trainDialog;
	// why: rows of trains that have left would otherwise stay in the tooltip forever.
	const ids = Object.keys(s.timetables);
	if (ids.length === 0 || ids.every((id) => live.has(Number(id)))) {
		return { view, callOnArmed, warningResume, trainMenu, trainDialog };
	}
	const timetables: Record<number, TrainTimetableRow[]> = Object.fromEntries(
		Object.entries(s.timetables).filter(([id]) => live.has(Number(id))),
	);
	return {
		view,
		callOnArmed,
		warningResume,
		timetables,
		trainMenu,
		trainDialog,
	};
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
	appendLog: (lines, replayed = false) =>
		set((s) => {
			const first = (s.log[s.log.length - 1]?.seq ?? 0) + 1;
			const numbered = lines.map((line, i) => ({ ...line, seq: first + i }));
			const shown = replayed
				? []
				: numbered.flatMap(({ seq, screen }) =>
						screen === undefined ? [] : [{ seq, text: screen }],
					);
			return {
				log: [...s.log, ...numbered].slice(-LOG_LIMIT),
				warnings: [...s.warnings, ...shown].slice(-WARNING_LIMIT),
			};
		}),
	removeWarning: (seq) =>
		set((s) => ({ warnings: s.warnings.filter((w) => w.seq !== seq) })),
	setClockHeldByWarnings: (clockHeldByWarnings) => set({ clockHeldByWarnings }),
	setWarningResume: (warningResume) => set({ warningResume }),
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
	toggleNextIn: () => set((s) => ({ showNextIn: !s.showNextIn })),
	reset: () => set({ ...initial }),
}));

/** why: one answer for the keys and for Escape, so neither can act behind a dialog the other yields to. */
export const operateDialogOpen = ({
	trainDialog,
	lockPrompt,
	view,
}: OperateState): boolean =>
	trainDialog !== null ||
	lockPrompt !== null ||
	(view?.message ?? null) !== null;
