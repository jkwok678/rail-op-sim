import {
	analyseTimetable,
	type Timetable,
	type TimetableAnalysis,
} from "@rail-op-sim/shared";
import { useState } from "react";
import { placement } from "#/editor/placement";
import { type TrackStatus, useEditorStore } from "#/store/editor-store";
import { operateBlockedReason } from "#/store/mode-store";
import { useTimetableStore } from "#/store/timetable-store";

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
	close: () => void;
}

export function useTimetableAnalysis(): TimetableAnalysisState {
	const timetable = useTimetableStore((s) => s.timetable);
	const issues = useTimetableStore((s) => s.issues);
	const trackStatus = useEditorStore((s) => s.trackStatus);
	const [result, setResult] = useState<AnalysisResult | null>(null);

	return {
		blockedReason: operateBlockedReason(trackStatus, timetable, issues),
		analysis: result?.analysis ?? null,
		outOfDate:
			result !== null &&
			(result.timetable !== timetable || result.trackStatus !== trackStatus),
		run: () => {
			const map = placement.current?.map;
			if (!map) return;
			setResult({
				analysis: analyseTimetable(timetable, map),
				timetable,
				trackStatus,
			});
		},
		close: () => setResult(null),
	};
}
