import {
	analyseTimetable,
	type ClashRanges,
	type Timetable,
	type TimetableAnalysis,
} from "@rail-op-sim/shared";
import { useState } from "react";
import { create } from "zustand";
import { placement } from "#/editor/placement";
import { exportTimetableAnalysis } from "#/lib/timetableExport";
import { type TrackStatus, useEditorStore } from "#/store/editor-store";
import { operateBlockedReason } from "#/store/mode-store";
import { useTimetableStore } from "#/store/timetable-store";

/** why: as in RailOS, kept until the app is closed, and not only while the panel is open. */
export const useClashRanges = create<ClashRanges>(() => ({
	arrivals: 0,
	departures: 0,
}));

/** why: the timetable and the track status are replaced on every edit, so keeping the ones it was made from shows when it is out of date. */
interface AnalysisResult {
	analysis: TimetableAnalysis;
	timetable: Timetable;
	trackStatus: TrackStatus | null;
}

export interface TimetableAnalysisState {
	/** why: what is analysed must be fit to run: a finished railway and a timetable with no errors. */
	blockedReason: string | null;
	/** why: null until it is first run, and once closed. */
	analysis: TimetableAnalysis | null;
	outOfDate: boolean;
	run: () => void;
	/** why: runs again at once, so the results always match the numbers beside them. */
	setRanges: (ranges: Partial<ClashRanges>) => void;
	save: () => void;
	close: () => void;
}

export function useTimetableAnalysis(): TimetableAnalysisState {
	const timetable = useTimetableStore((s) => s.timetable);
	const issues = useTimetableStore((s) => s.issues);
	const trackStatus = useEditorStore((s) => s.trackStatus);
	const [result, setResult] = useState<AnalysisResult | null>(null);

	const blockedReason = operateBlockedReason(trackStatus, timetable, issues);

	const run = () => {
		const map = placement.current?.map;
		if (!map) return;
		setResult({
			analysis: analyseTimetable(timetable, map, useClashRanges.getState()),
			timetable,
			trackStatus,
		});
	};

	return {
		blockedReason,
		analysis: result?.analysis ?? null,
		outOfDate:
			result !== null &&
			(result.timetable !== timetable || result.trackStatus !== trackStatus),
		run,
		setRanges: (ranges) => {
			useClashRanges.setState(ranges);
			if (blockedReason === null) run();
		},
		save: () => {
			if (result) exportTimetableAnalysis(result.analysis, result.timetable);
		},
		close: () => setResult(null),
	};
}
