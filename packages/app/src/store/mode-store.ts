import {
	hasErrors,
	type SimView,
	type Timetable,
	type TimetableIssue,
} from "@rail-op-sim/shared";
import { create } from "zustand";
import { debugLog } from "#/lib/debugLogger";
import { type TrackStatus, useEditorStore } from "#/store/editor-store";
import { useOperateStore } from "#/store/operate-store";
import { useTimetableStore } from "#/store/timetable-store";

/**
 * why: modes are exclusive. Editing the map and the timetable at once would
 * silently invalidate services the user is not looking at. Its own store,
 * above the other two, so switching mode can reset each without either
 * importing the other.
 */
export type AppMode = "railway" | "timetable" | "operate";

export interface ModeState {
	mode: AppMode;
	/** why: a refused gate is easy to miss as a tooltip or a silent hotkey, so the screen says why. */
	blockedNotice: AppMode | null;
	dismissBlockedNotice: () => void;
	/** why: `discardSession` is for a caller that has already asked, so the user is not asked twice. */
	setMode: (mode: AppMode, options?: { discardSession?: boolean }) => boolean;
	/** why: leaving a session whose clock has started throws it away. Swapped out by tests. */
	confirmLeaveOperate: () => boolean;
}

/** why: services book named platforms and run along preferred directions, so joined is not enough. */
export function timetableBlockedReason(
	trackStatus: TrackStatus | null,
): string | null {
	if (trackStatus?.complete) return null;
	if (!trackStatus || trackStatus.total === 0) return "Build a railway first";
	return "Finish the railway first — every element named and directed";
}

/** why: a timetable with a fault in it cannot be run, nor written out run by run. */
export function unusableTimetableReason(
	timetable: Timetable,
	issues: readonly TimetableIssue[],
): string | null {
	if (timetable.services.length === 0) return "Write a timetable first";
	if (hasErrors(issues)) return "Fix the timetable's errors first";
	return null;
}

/** why: operate needs a complete railway plus a timetable that has services and no errors. */
export function operateBlockedReason(
	trackStatus: TrackStatus | null,
	timetable: Timetable,
	issues: readonly TimetableIssue[],
): string | null {
	return (
		timetableBlockedReason(trackStatus) ??
		unusableTimetableReason(timetable, issues)
	);
}

/** why: a session that errored has nothing left worth confirming. Its engine is gone. */
export function startedSession(): SimView | null {
	if (useModeStore.getState().mode !== "operate") return null;
	const { status, view } = useOperateStore.getState();
	if (status === "error" || !view || view.run === "prestart") return null;
	return view;
}

export const useModeStore = create<ModeState>((set, get) => ({
	mode: "railway",
	blockedNotice: null,
	dismissBlockedNotice: () => set({ blockedNotice: null }),

	setMode: (mode, { discardSession = false } = {}) => {
		const prev = get().mode;
		if (mode === prev) return true;

		if (
			!discardSession &&
			startedSession() !== null &&
			!get().confirmLeaveOperate()
		) {
			return false;
		}

		if (mode !== "railway") {
			const reason = blockedReason(mode);
			if (reason) {
				debugLog("store", `setMode: ${mode} refused — ${reason}`);
				set({ blockedNotice: mode });
				return false;
			}
			// why: Select cancels a half-made gesture, dialog or section the railway tools left behind.
			useEditorStore.getState().setTool("select");
		}

		if (prev === "timetable") {
			// why: the canvas must not keep waiting for a click on behalf of an editor that is gone.
			useTimetableStore.getState().cancelCellPick();
		}

		debugLog("store", `setMode: ${prev} → ${mode}`);
		set({ mode, blockedNotice: null });
		return true;
	},

	confirmLeaveOperate: () =>
		typeof window === "undefined" ||
		window.confirm(
			"Leave operate mode? The running session will be lost. The railway and timetable are kept.",
		),
}));

function dismissBlockedNoticeIfClear(): void {
	const notice = useModeStore.getState().blockedNotice;
	if (notice !== null && blockedReason(notice) === null) {
		useModeStore.setState({ blockedNotice: null });
	}
}

useEditorStore.subscribe((state, prev) => {
	if (state.trackStatus !== prev.trackStatus) dismissBlockedNoticeIfClear();
});

useTimetableStore.subscribe((state, prev) => {
	if (state.timetable !== prev.timetable || state.issues !== prev.issues) {
		dismissBlockedNoticeIfClear();
	}
});

export function blockedReason(mode: AppMode): string | null {
	const { trackStatus } = useEditorStore.getState();
	switch (mode) {
		case "railway":
			return null;
		case "timetable":
			return timetableBlockedReason(trackStatus);
		case "operate": {
			const { timetable, issues } = useTimetableStore.getState();
			return operateBlockedReason(trackStatus, timetable, issues);
		}
	}
}

export function useBlockedReasons(): Record<AppMode, string | null> {
	const trackStatus = useEditorStore((s) => s.trackStatus);
	const timetable = useTimetableStore((s) => s.timetable);
	const issues = useTimetableStore((s) => s.issues);
	return {
		railway: null,
		timetable: timetableBlockedReason(trackStatus),
		operate: operateBlockedReason(trackStatus, timetable, issues),
	};
}
