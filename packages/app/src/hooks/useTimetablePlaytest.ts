import {
	type PlaytestProgress,
	type PlaytestReport,
	serializeMap,
	type Timetable,
} from "@rail-op-sim/shared";
import { create } from "zustand";
import { placement } from "#/editor/placement";
import { type PlaytestHandle, playtestClient } from "#/host/playtest-client";
import { type TrackStatus, useEditorStore } from "#/store/editor-store";
import { operateBlockedReason, useModeStore } from "#/store/mode-store";
import { useTimetableStore } from "#/store/timetable-store";

export type PlaytestDuration = 30 | 60 | 120 | "full";

export const PLAYTEST_DURATION_OPTIONS: readonly {
	value: PlaytestDuration;
	label: string;
}[] = [
	{ value: 30, label: "30 min" },
	{ value: 60, label: "1 hour" },
	{ value: 120, label: "2 hours" },
	{ value: "full", label: "Full timetable" },
];

interface PlaytestStoreState {
	open: boolean;
	duration: PlaytestDuration;
	running: boolean;
	progress: PlaytestProgress | null;
	report: PlaytestReport | null;
	error: string | null;
	runTimetable: Timetable | null;
	runTrackStatus: TrackStatus | null;
}

const CLOSED_STATE: Omit<PlaytestStoreState, "duration"> = {
	open: false,
	running: false,
	progress: null,
	report: null,
	error: null,
	runTimetable: null,
	runTrackStatus: null,
};

/** why: shared store lets a module-level subscription reset state when another timetable loads without useEffect. */
const usePlaytestStore = create<PlaytestStoreState>(() => ({
	duration: 60,
	...CLOSED_STATE,
}));

let activeHandle: PlaytestHandle | null = null;
let runToken = 0;

function cancelAndReset(): void {
	runToken += 1;
	const handle = activeHandle;
	activeHandle = null;
	handle?.cancel();
	usePlaytestStore.setState(CLOSED_STATE);
}

let lastLoadCount = useTimetableStore.getState().loadCount;
useTimetableStore.subscribe((state) => {
	if (state.loadCount === lastLoadCount) return;
	lastLoadCount = state.loadCount;
	cancelAndReset();
});

useModeStore.subscribe((state, prev) => {
	// why: leaving timetable mode should not leave a playtest worker competing with operate mode.
	if (prev.mode === "timetable" && state.mode !== "timetable") {
		activeHandle?.cancel();
	}
});

export interface TimetablePlaytestState {
	blockedReason: string | null;
	open: boolean;
	duration: PlaytestDuration;
	running: boolean;
	progress: PlaytestProgress | null;
	report: PlaytestReport | null;
	error: string | null;
	outOfDate: boolean;
	openAndRun: () => void;
	run: (durationOverride?: PlaytestDuration) => void;
	setDuration: (duration: PlaytestDuration) => void;
	cancel: () => void;
	close: () => void;
}

function startRun(durationOverride?: PlaytestDuration): void {
	const map = placement.current?.map;
	const { timetable, issues } = useTimetableStore.getState();
	const { trackStatus } = useEditorStore.getState();
	if (!map || operateBlockedReason(trackStatus, timetable, issues) !== null) {
		return;
	}

	const previous = activeHandle;
	activeHandle = null;
	const token = ++runToken;
	previous?.cancel();

	const duration = durationOverride ?? usePlaytestStore.getState().duration;
	usePlaytestStore.setState({
		open: true,
		duration,
		running: true,
		progress: null,
		report: null,
		error: null,
		runTimetable: timetable,
		runTrackStatus: trackStatus,
	});

	let handle: PlaytestHandle;
	try {
		handle = playtestClient.run(serializeMap(map), timetable, {
			durationMinutes: duration,
			// why: the player sees the progress and can cancel, so a big railway is played to the end.
			maxWallMs: null,
			onProgress: (progress) => {
				if (token !== runToken) return;
				usePlaytestStore.setState({ progress });
			},
		});
	} catch (err) {
		if (token !== runToken) return;
		usePlaytestStore.setState({
			running: false,
			progress: null,
			error: err instanceof Error ? err.message : String(err),
		});
		return;
	}

	activeHandle = handle;
	handle.promise.then(
		(report) => {
			if (token !== runToken) return;
			activeHandle = null;
			usePlaytestStore.setState({
				running: false,
				progress: null,
				report,
				error: null,
			});
		},
		(err: unknown) => {
			if (token !== runToken) return;
			activeHandle = null;
			usePlaytestStore.setState({
				running: false,
				progress: null,
				error: err instanceof Error ? err.message : String(err),
			});
		},
	);
}

export function resetTimetablePlaytest(): void {
	cancelAndReset();
	usePlaytestStore.setState({ duration: 60 });
}

export function useTimetablePlaytest(): TimetablePlaytestState {
	const timetable = useTimetableStore((s) => s.timetable);
	const issues = useTimetableStore((s) => s.issues);
	const trackStatus = useEditorStore((s) => s.trackStatus);
	const state = usePlaytestStore();

	const blockedReason = operateBlockedReason(trackStatus, timetable, issues);
	const outOfDate =
		!state.running &&
		state.report !== null &&
		(state.runTimetable !== timetable || state.runTrackStatus !== trackStatus);

	return {
		blockedReason,
		open: state.open,
		duration: state.duration,
		running: state.running,
		progress: state.progress,
		report: state.report,
		error: state.error,
		outOfDate,
		openAndRun: () => startRun(),
		run: (durationOverride) => startRun(durationOverride),
		setDuration: (duration) => usePlaytestStore.setState({ duration }),
		cancel: () => {
			activeHandle?.cancel();
		},
		close: () => cancelAndReset(),
	};
}
