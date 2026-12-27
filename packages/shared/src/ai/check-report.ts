import {
	Concourse,
	type NamedElement,
	NamedLocation,
} from "../railway/element";
import type { Map_ } from "../railway/map/map";
import {
	getConnectivityReport,
	type PreferredDirectionIssueReason,
} from "../railway/map/map-connectivity";
import { analyseTimetable } from "../railway/timetable/analysis/analyse";
import type {
	ClashRanges,
	ClashRow,
} from "../railway/timetable/analysis/clashes";
import type { DirectionFinding } from "../railway/timetable/analysis/directions";
import type { OccupancyRow } from "../railway/timetable/analysis/occupancy";
import { locationToCell } from "../railway/timetable/locations";
import type { Cell, Timetable } from "../railway/timetable/types";
import {
	type TimetableIssue,
	validateTimetable,
} from "../railway/timetable/validate";
import { Track } from "../railway/track/track";

/** why: bounds each detail list so neither UI panels nor AI tool turns are flooded by large maps. */
export const DEFAULT_CHECK_REPORT_LIMIT = 25;

export const DEFAULT_CLASH_RANGES: ClashRanges = {
	arrivals: 0,
	departures: 0,
};

export interface CappedList<T> {
	total: number;
	items: T[];
	truncated: boolean;
}

export interface CheckReportOptions {
	maxItems?: number;
	clashRanges?: ClashRanges;
}

export interface DanglingLinkSummary {
	cell: Cell;
	links: number[];
}

export type UnnamedElementKind =
	| "namedLocation"
	| "concourse"
	| "bridgeUnderpass"
	| "platform"
	| "other";

export interface UnnamedElementSummary {
	cell: Cell;
	kind: UnnamedElementKind;
}

export interface BrokenRouteSummary {
	cell: Cell;
	entry: number;
	exit: number;
	reason: PreferredDirectionIssueReason;
}

export interface ConnectivityCounts {
	dangling: number;
	unpairedLinked: number;
	unnamed: number;
	undirected: number;
	brokenRoutes: number;
}

export interface ConnectivitySummary {
	total: number;
	connected: boolean;
	complete: boolean;
	counts: ConnectivityCounts;
	dangling: CappedList<DanglingLinkSummary>;
	unpairedLinked: CappedList<Cell>;
	unnamed: CappedList<UnnamedElementSummary>;
	undirected: CappedList<Cell>;
	brokenRoutes: CappedList<BrokenRouteSummary>;
}

export interface ValidationSummary {
	errorCount: number;
	warningCount: number;
	byCode: Record<string, number>;
	issues: CappedList<TimetableIssue>;
}

export interface AnalysisCounts {
	occupancy: number;
	overfull: number;
	arrivalClashes: number;
	fullArrivalClashes: number;
	departureClashes: number;
	fullDepartureClashes: number;
	directions: number;
}

export interface AnalysisSummary {
	counts: AnalysisCounts;
	arrivalsWithinMinutes: number;
	departuresWithinMinutes: number;
	occupancy: CappedList<OccupancyRow>;
	arrivalClashes: CappedList<ClashRow>;
	departureClashes: CappedList<ClashRow>;
	directions: CappedList<DirectionFinding>;
}

export interface CheckReport {
	ok: boolean;
	readyToOperate: boolean;
	connectivity: ConnectivitySummary;
	validation: ValidationSummary;
	analysis: AnalysisSummary | null;
	analysisSkippedReason: string | null;
}

function normalizeMaxItems(raw: number | undefined): number {
	if (raw === undefined || !Number.isFinite(raw)) {
		return DEFAULT_CHECK_REPORT_LIMIT;
	}
	return Math.max(0, Math.floor(raw));
}

function capList<T>(items: readonly T[], maxItems: number): CappedList<T> {
	return {
		total: items.length,
		items: items.slice(0, maxItems),
		truncated: items.length > maxItems,
	};
}

function cellOf(map: Map_, element: NamedElement): Cell {
	return locationToCell(map, element.getLocationX(), element.getLocationY());
}

function unnamedElementKind(el: NamedElement): UnnamedElementKind {
	if (el instanceof NamedLocation) return "namedLocation";
	if (el instanceof Concourse) return "concourse";
	if (el instanceof Track) {
		return el.data.kind === "bridgeUnderpass" ? "bridgeUnderpass" : "platform";
	}
	return "other";
}

function summarizeConnectivity(
	map: Map_,
	maxItems: number,
): ConnectivitySummary {
	const report = getConnectivityReport(map);
	const dangling = report.dangling.map(({ track, links }) => ({
		cell: cellOf(map, track),
		links: [...links],
	}));
	const unpairedLinked = report.unpairedLinked.map((track) =>
		cellOf(map, track),
	);
	const unnamed = report.unnamed.map((el) => ({
		cell: cellOf(map, el),
		kind: unnamedElementKind(el),
	}));
	const undirected = report.undirected.map((track) => cellOf(map, track));
	const brokenRoutes = report.brokenRoutes.map(({ track, pair, reason }) => ({
		cell: cellOf(map, track),
		entry: pair.entry,
		exit: pair.exit,
		reason,
	}));

	return {
		total: report.total,
		connected: report.connected,
		complete: report.complete,
		counts: {
			dangling: dangling.length,
			unpairedLinked: unpairedLinked.length,
			unnamed: unnamed.length,
			undirected: undirected.length,
			brokenRoutes: brokenRoutes.length,
		},
		dangling: capList(dangling, maxItems),
		unpairedLinked: capList(unpairedLinked, maxItems),
		unnamed: capList(unnamed, maxItems),
		undirected: capList(undirected, maxItems),
		brokenRoutes: capList(brokenRoutes, maxItems),
	};
}

function summarizeValidation(
	map: Map_,
	timetable: Timetable,
	maxItems: number,
): ValidationSummary {
	const issues = validateTimetable(timetable, map);
	let errorCount = 0;
	let warningCount = 0;
	const byCode: Record<string, number> = {};
	for (const issue of issues) {
		if (issue.severity === "error") errorCount++;
		else warningCount++;
		byCode[issue.code] = (byCode[issue.code] ?? 0) + 1;
	}
	// why: errors must precede warnings so capping never hides blocking errors behind warnings.
	const prioritized = [...issues].sort(
		(a, b) => Number(a.severity !== "error") - Number(b.severity !== "error"),
	);
	return {
		errorCount,
		warningCount,
		byCode,
		issues: capList(prioritized, maxItems),
	};
}

function analysisSkipReason(
	connected: boolean,
	errorCount: number,
): string | null {
	const reasons: string[] = [];
	if (!connected) reasons.push("the railway is not connected");
	if (errorCount > 0) {
		reasons.push(
			`the timetable has ${errorCount} validation ${errorCount === 1 ? "error" : "errors"}`,
		);
	}
	return reasons.length > 0
		? `Skipped because ${reasons.join(" and ")}.`
		: null;
}

function summarizeAnalysis(
	map: Map_,
	timetable: Timetable,
	clashRanges: ClashRanges,
	maxItems: number,
): AnalysisSummary {
	const raw = analyseTimetable(timetable, map, clashRanges);
	const occupancy = [...raw.occupancy].sort(
		(a, b) => Number(b.overfull) - Number(a.overfull),
	);
	const arrivalClashes = [...raw.arrivals.rows].sort(
		(a, b) => Number(b.full) - Number(a.full),
	);
	const departureClashes = [...raw.departures.rows].sort(
		(a, b) => Number(b.full) - Number(a.full),
	);

	return {
		counts: {
			occupancy: occupancy.length,
			overfull: occupancy.filter((row) => row.overfull).length,
			arrivalClashes: arrivalClashes.length,
			fullArrivalClashes: arrivalClashes.filter((row) => row.full).length,
			departureClashes: departureClashes.length,
			fullDepartureClashes: departureClashes.filter((row) => row.full).length,
			directions: raw.directions.length,
		},
		arrivalsWithinMinutes: raw.arrivals.withinMinutes,
		departuresWithinMinutes: raw.departures.withinMinutes,
		occupancy: capList(occupancy, maxItems),
		arrivalClashes: capList(arrivalClashes, maxItems),
		departureClashes: capList(departureClashes, maxItems),
		directions: capList(raw.directions, maxItems),
	};
}

export function checkReport(
	map: Map_,
	timetable: Timetable,
	options: CheckReportOptions = {},
): CheckReport {
	const maxItems = normalizeMaxItems(options.maxItems);
	const clashRanges = options.clashRanges ?? DEFAULT_CLASH_RANGES;

	const connectivity = summarizeConnectivity(map, maxItems);
	const validation = summarizeValidation(map, timetable, maxItems);
	const analysisSkippedReason = analysisSkipReason(
		connectivity.connected,
		validation.errorCount,
	);
	// why: analyseTimetable only walks tracks, names, and exits, so connected-but-incomplete maps are safe to analyse once validation has no errors.
	const analysis =
		analysisSkippedReason === null
			? summarizeAnalysis(map, timetable, clashRanges, maxItems)
			: null;
	const ok = connectivity.complete && validation.errorCount === 0;

	return {
		ok,
		readyToOperate: ok && timetable.services.length > 0,
		connectivity,
		validation,
		analysis,
		analysisSkippedReason,
	};
}
