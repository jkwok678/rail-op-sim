import {
	type FullLog,
	formatSimTime,
	performanceAt,
	type SimTime,
	type SimView,
} from "@rail-op-sim/shared";
import { fileStamp } from "#/lib/fileStamp";
import {
	type EventSummaryRow,
	summarisePerformance,
} from "#/lib/performanceSummary";

/**
 * why: RailOS writes its performance log to a file as it goes, then its
 * summary, overall score and rating when operation stops (`SendPerformanceSummary`,
 * `TrainUnit.cpp:21999`). This builds the same text from what the engine holds.
 */

const STARS = "***************************************";

export interface PerformanceLogInput {
	log: FullLog;
	/** why: the file's first lines name the timetable and the time it starts. */
	timetableTitle: string | undefined;
	startTime: SimTime;
	view: Pick<SimView, "time" | "counters" | "scoring" | "disruptions">;
}

/** why: RailOS prints `FormatFloat("####0.0")`. */
const oneDecimal = (n: number): string => n.toFixed(1);

const countOf = (n: number, singular: string, plural: string): string =>
	`${n} ${n === 1 ? singular : plural}`;

/** why: one RailOS group is on-time, late and (where a train can be early) early, each worded for one or many. */
function eventLines(
	row: EventSummaryRow,
	noun: string,
	nouns: string,
): string[] {
	const lines = [countOf(row.onTime, `on-time ${noun}`, `on-time ${nouns}`)];
	const spread = (n: number, mins: number, kind: string): string =>
		n > 1
			? `${n} ${kind} ${nouns} (average ${oneDecimal(mins / n)} min)`
			: n === 1
				? `${n} ${kind} ${noun} (${oneDecimal(mins)} min)`
				: `${n} ${kind} ${nouns}`;
	lines.push(spread(row.late, row.lateMins, "late"));
	if (row.early !== null && row.earlyMins !== null) {
		lines.push(spread(row.early, row.earlyMins, "early"));
	}
	return lines;
}

/** why: RailOS's own wording, including the two spaces it puts before the line when there are several minutes. */
function maxLatenessLine(mins: number, line: string | null): string {
	if (mins === 1) return `Maximum lateness 1 minute (${line})`;
	if (mins > 0) return `Maximum lateness ${mins} minutes  (${line})`;
	return `Maximum lateness ${mins} minutes`;
}

function summaryLines(view: PerformanceLogInput["view"]): string[] {
	const summary = summarisePerformance(view);
	const { counters } = view;
	const { excessLcDownMins } = performanceAt(view);
	const randomDelayMins = Math.trunc(counters.randomDelayMins);
	const [arrivals, passes, departures, exits] = summary.events;
	if (!arrivals || !passes || !departures || !exits) {
		throw new Error("The summary is missing a group of events.");
	}
	return [
		...eventLines(arrivals, "arrival", "arrivals"),
		...eventLines(passes, "pass", "passes"),
		...eventLines(exits, "exit", "exits"),
		...eventLines(departures, "departure", "departures"),
		maxLatenessLine(summary.maxLateness.mins, summary.maxLateness.line),
		...(excessLcDownMins > 0
			? [
					`${oneDecimal(excessLcDownMins)} excess minutes of level crossing barrier down time`,
				]
			: []),
		...(randomDelayMins > 0
			? [
					`${randomDelayMins} minutes lost due to random delays when stopped at locations`,
				]
			: []),
		countOf(counters.missedStops, "missed stop", "missed stops"),
		countOf(
			counters.otherMissedEvents,
			"other missed event",
			"other missed events",
		),
		countOf(
			counters.skippedEvents,
			"skipped timetable event",
			"skipped timetable events",
		),
		countOf(
			counters.unexpectedExits,
			"unexpected train exit",
			"unexpected train exits",
		),
		countOf(
			counters.incorrectExits,
			"incorrect train exit",
			"incorrect train exits",
		),
		countOf(counters.trainFailures, "train failure", "train failures"),
		...(summary.trainFailureHours > 0
			? [
					countOf(
						summary.trainFailureHours,
						"hour mean time between train failures",
						"hours mean time between train failures",
					),
				]
			: []),
		...(summary.unreached
			? [
					`${summary.unreached.count} locations that trains failed to reach (average lateness ${oneDecimal(summary.unreached.averageLateMins)} min)`,
				]
			: []),
		countOf(counters.spadRisks, "SPAD risk", "SPAD risks"),
		countOf(counters.spads, "SPAD", "SPADs"),
		countOf(counters.derailments, "derailment", "derailments"),
		countOf(counters.crashedTrains, "crashed train", "crashed trains"),
	];
}

export function performanceLogText({
	log,
	timetableTitle,
	startTime,
	view,
}: PerformanceLogInput): string {
	const { score } = summarisePerformance(view);
	const head = [
		"Performance Log:",
		...(timetableTitle ? [`Timetable: ${timetableTitle}`] : []),
		`Start Time: ${formatSimTime(startTime)}`,
		...(log.cut ? ["Earlier lines of the log are not in this file."] : []),
	];
	const verdict = score.scored
		? `Overall score: ${score.percent}%\nOverall rating: ${score.rating}`
		: score.message;
	return [
		...head,
		...log.lines.map((line) => line.text),
		"",
		"",
		STARS,
		"",
		"Performance summary:",
		...summaryLines(view),
		"",
		STARS,
		"",
		verdict,
		"",
		STARS,
	].join("\n");
}

/** why: RailOS names it `Log dd-mm-yyyy hh.nn.ss; Railway; Timetable.txt`, and a name cannot hold the characters it avoids. */
export function performanceLogFileName(
	at: Date,
	timetableTitle: string | undefined,
): string {
	const stamp = fileStamp(at);
	const title = timetableTitle?.replace(/[\\/:*?"<>|]/g, "-").trim();
	return title ? `Log ${stamp}; ${title}.txt` : `Log ${stamp}.txt`;
}
