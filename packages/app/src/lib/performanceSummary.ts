import {
	type Counters,
	type MaxLateness,
	performanceAt,
	type Score,
	type SimView,
} from "@rail-op-sim/shared";

/** why: pure, so the scorecard tests without the operate panel. */

export interface EventSummaryRow {
	label: string;
	onTime: number;
	late: number;
	early: number | null;
	lateMins: number;
	earlyMins: number | null;
}

export type IncidentSeverity = "warning" | "error";

export interface IncidentRow {
	label: string;
	value: number;
	severity: IncidentSeverity;
	/** why: minutes go through `formatMinutes`; a count is shown as a bare number. */
	unit: "count" | "minutes";
}

export interface PerformanceSummary {
	events: EventSummaryRow[];
	timed: number;
	onTime: number;
	punctuality: number | null;
	incidents: IncidentRow[];
	/**
	 * why: crashed trains are left out. The engine counts trains, not events
	 * (a collision adds 2), so they get their own headline part.
	 */
	incidentCount: number;
	headline: HeadlinePart[];
}

export interface HeadlinePart {
	text: string;
	/** why: null is neutral; a severity only colours a part that needs attention. */
	severity: IncidentSeverity | null;
}

/** why: the counters alone say nothing of late locations or the score, which need the clock. */
export interface ScoredSummary extends PerformanceSummary {
	score: Score;
	/** why: null when there are none, as RailOS says nothing then. */
	unreached: { count: number; averageLateMins: number } | null;
	maxLateness: MaxLateness;
	/** why: 0 when trains cannot fail, as the setting itself is. */
	trainFailureHours: number;
}

/**
 * why: the whole summary from the view, as RailOS writes it on stopping. The
 * excess crossing time is the one the score used, so the two agree.
 */
export function summarisePerformance(
	view: Pick<SimView, "time" | "counters" | "scoring" | "disruptions">,
): ScoredSummary {
	const performance = performanceAt(view);
	const { count, lateMins } = performance.unreached;
	const base = summariseCounters({
		...view.counters,
		excessLcDownMins: performance.excessLcDownMins,
	});
	const headline: HeadlinePart[] = [
		{
			text: performance.score.scored
				? `Score ${performance.score.percent}%`
				: "No score",
			severity: null,
		},
		...base.headline,
	];
	return {
		...base,
		headline,
		incidents: [
			...base.incidents,
			{
				label: "Skipped timetable events",
				value: view.counters.skippedEvents,
				severity: "warning",
				unit: "count",
			},
			{
				label: "Random delays",
				value: Math.trunc(view.counters.randomDelayMins),
				severity: "warning",
				unit: "minutes",
			},
			{
				label: "Train failures",
				value: view.counters.trainFailures,
				severity: "warning",
				unit: "count",
			},
		],
		score: performance.score,
		unreached: count > 0 ? { count, averageLateMins: lateMins / count } : null,
		maxLateness: performance.maxLateness,
		trainFailureHours: view.disruptions.trainFailureHours,
	};
}

export function summariseCounters(c: Counters): PerformanceSummary {
	const events: EventSummaryRow[] = [
		{
			label: "Arrivals",
			onTime: c.onTimeArrivals,
			late: c.lateArrivals,
			early: c.earlyArrivals,
			lateMins: c.totLateArrMins,
			earlyMins: c.totEarlyArrMins,
		},
		{
			label: "Passes",
			onTime: c.onTimePasses,
			late: c.latePasses,
			early: c.earlyPasses,
			lateMins: c.totLatePassMins,
			earlyMins: c.totEarlyPassMins,
		},
		{
			label: "Departures",
			onTime: c.onTimeDeps,
			late: c.lateDeps,
			early: null,
			lateMins: c.totLateDepMins,
			earlyMins: null,
		},
		{
			label: "Exits",
			onTime: c.onTimeExits,
			late: c.lateExits,
			early: c.earlyExits,
			lateMins: c.totLateExitMins,
			earlyMins: c.totEarlyExitMins,
		},
	];

	let onTime = 0;
	let timed = 0;
	for (const row of events) {
		onTime += row.onTime;
		timed += row.onTime + row.late + (row.early ?? 0);
	}
	const punctuality = timed === 0 ? null : onTime / timed;

	const incidents: IncidentRow[] = [
		{
			label: "Missed stops",
			value: c.missedStops,
			severity: "warning",
			unit: "count",
		},
		{
			label: "Other missed events",
			value: c.otherMissedEvents,
			severity: "warning",
			unit: "count",
		},
		{
			label: "Unexpected exits",
			value: c.unexpectedExits,
			severity: "warning",
			unit: "count",
		},
		{
			label: "Incorrect exits",
			value: c.incorrectExits,
			severity: "warning",
			unit: "count",
		},
		{ label: "SPADs", value: c.spads, severity: "error", unit: "count" },
		{
			label: "SPAD risks",
			value: c.spadRisks,
			severity: "warning",
			unit: "count",
		},
		{
			label: "Derailments",
			value: c.derailments,
			severity: "error",
			unit: "count",
		},
		{
			label: "Crashed trains",
			value: c.crashedTrains,
			severity: "error",
			unit: "count",
		},
		{
			label: "Excess crossing-down time",
			value: c.excessLcDownMins,
			severity: "warning",
			unit: "minutes",
		},
	];

	const incidentCount =
		c.missedStops +
		c.otherMissedEvents +
		c.unexpectedExits +
		c.incorrectExits +
		c.spads +
		c.spadRisks;

	const headline: HeadlinePart[] = [
		{ text: `${formatPunctuality(punctuality)} on time`, severity: null },
		{
			text: `${incidentCount} ${incidentCount === 1 ? "incident" : "incidents"}`,
			severity: c.spads > 0 ? "error" : incidentCount > 0 ? "warning" : null,
		},
	];
	if (c.derailments > 0) {
		headline.push({
			text: `${c.derailments} ${c.derailments === 1 ? "train" : "trains"} derailed`,
			severity: "error",
		});
	}
	if (c.crashedTrains > 0) {
		headline.push({
			text: `${c.crashedTrains} ${c.crashedTrains === 1 ? "train" : "trains"} crashed`,
			severity: "error",
		});
	}
	const lcText = formatMinutes(c.excessLcDownMins);
	if (lcText !== "0 min") {
		headline.push({
			text: `${lcText} excess crossing time`,
			severity: "warning",
		});
	}

	return {
		events,
		timed,
		onTime,
		punctuality,
		incidents,
		incidentCount,
		headline,
	};
}

/** why: "—" before any timed event, so 0% is not shown for a session that has not started. */
export function formatPunctuality(p: number | null): string {
	if (p === null) return "—";
	return `${Math.round(p * 100)}%`;
}

/** why: one decimal only when fractional, so 12 stays "12 min" and 2.5 is not rounded away. */
export function formatMinutes(m: number): string {
	const rounded = Math.round(m * 10) / 10 || 0;
	return Number.isInteger(rounded)
		? `${rounded} min`
		: `${rounded.toFixed(1)} min`;
}

/** why: RailOS says "1 minute" and "2 minutes". */
export function formatWholeMinutes(m: number): string {
	return `${m} ${m === 1 ? "minute" : "minutes"}`;
}
