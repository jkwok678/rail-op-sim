import type { Counters, MaxLateness, SimView } from "./types";

/** why: RailOS allows three minutes of barriers down after a train has crossed, and the summary applies it to every crossing still down. */
const SUMMARY_ALLOWANCE_S = 180;
/** why: RailOS drops excess crossing time at or under this, so it cannot drag the score on its own. */
const MIN_EXCESS_MINS = 0.1;

export type Score =
	| { scored: true; percent: number; rating: string }
	| { scored: false; message: string };

export interface Performance {
	score: Score;
	/** why: locations a train has not reached though they were booked before now, for running trains and services not yet started. */
	unreached: { count: number; lateMins: number };
	/** why: the counter plus crossings still down, with anything at or under a tenth of a minute dropped, as RailOS does at summary time. */
	excessLcDownMins: number;
	maxLateness: MaxLateness;
}

export const NO_SCORE_MESSAGE =
	"There were no timetabled departures, arrivals or exits so there is insufficient information to provide a performance score or rating";

/** why: RailOS keeps these totals as C++ `float`, so each addition rounds to single precision. */
const single = Math.fround;

function excessLcDownMins(
	counters: Counters,
	downSince: readonly number[],
	now: number,
): number {
	let excess = single(counters.excessLcDownMins);
	for (const since of downSince) {
		const over = now - since - SUMMARY_ALLOWANCE_S;
		if (over > 0) excess = single(excess + over / 60);
	}
	return excess > MIN_EXCESS_MINS ? excess : 0;
}

function plainRating(
	percent: number,
	spadOrDerailed: boolean,
	crashed: boolean,
): string {
	if (percent === 100) return "Perfect!";
	if (percent >= 95) return "Excellent";
	if (percent >= 90) return "Very good";
	if (percent >= 80) return "Good";
	if (percent >= 70) return "Fair";
	if (percent >= 60) return "Unacceptable";
	if (percent >= 50) return "Poor";
	if (percent >= 40) return "Bad";
	if (percent >= 30) return "Very bad";
	if (percent >= 20) return "Terrible";
	if (percent >= 10) return "Appalling";
	if (percent >= 5) {
		return spadOrDerailed ? "Disastrous - potential loss of life" : "Dire";
	}
	return crashed ? "Catastrophic - loss of life" : "Abysmal";
}

/** why: RailOS makes no excuse for a good score, a loss of life or the very lowest rating. */
function failureNote(
	percent: number,
	spadOrDerailed: boolean,
	trainFailures: number,
): string {
	const excused =
		percent < 70 && percent >= 5 && !(percent < 10 && spadOrDerailed);
	if (!excused || trainFailures === 0) return "";
	const failures = trainFailures === 1 ? "failure" : "failures";
	return `, though the ${failures} would account for some poor performance`;
}

export function ratingFor(
	percent: number,
	spadOrDerailed: boolean,
	crashed: boolean,
	trainFailures: number,
): string {
	return (
		plainRating(percent, spadOrDerailed, crashed) +
		failureNote(percent, spadOrDerailed, trainFailures)
	);
}

/**
 * why: RailOS `SendPerformanceSummary`. `events` counts arrivals, departures
 * and exits, passes left out, with each unreached arrival standing for one.
 */
export function overallScore(
	c: Counters,
	unreached: Performance["unreached"],
	excessMins: number,
): Score {
	const events =
		c.onTimeArrivals +
		c.lateArrivals +
		c.earlyArrivals +
		c.onTimeDeps +
		c.lateDeps +
		unreached.count +
		c.earlyExits +
		c.lateExits +
		c.onTimeExits;
	const spadOrDerailed = c.spads > 0 || c.derailments > 0;
	const crashed = c.crashedTrains > 0;
	if (events === 0 && !spadOrDerailed && !crashed) {
		return { scored: false, message: NO_SCORE_MESSAGE };
	}
	// why: a crash overrides a SPAD or derailment, which override the formula.
	let percent = crashed ? 0 : spadOrDerailed ? 5 : 100;
	if (percent === 100 && events > 0) {
		// why: C++ keeps this as an `int`, so the fraction of a minute is dropped.
		const arrivalAndDepartureLateMins = Math.max(
			0,
			Math.trunc(c.totLateArrMins + c.totLateDepMins) -
				Math.trunc(c.randomDelayMins),
		);
		const lateMins =
			arrivalAndDepartureLateMins +
			unreached.lateMins +
			c.totLateExitMins +
			(c.otherMissedEvents + c.skippedEvents + c.unexpectedExits + excessMins) *
				15;
		const lateFactor = Math.exp((-0.1732 * lateMins) / events);
		const faultFactor = Math.exp(
			(-17.33 * (c.missedStops + c.spadRisks + c.incorrectExits)) / events,
		);
		percent = Math.trunc(100 * (lateFactor * faultFactor));
	}
	return {
		scored: true,
		percent,
		rating: ratingFor(percent, spadOrDerailed, crashed, c.trainFailures),
	};
}

/** why: everything the summary shows that depends on the clock, from the view alone, so the panel and a saved file give the same figures. */
export function performanceAt({
	time,
	counters,
	scoring,
}: Pick<SimView, "time" | "counters" | "scoring">): Performance {
	const { count, bookedSum } = scoring.unreached;
	const unreached = {
		count,
		lateMins: single((count * time - bookedSum) / 60),
	};
	const excess = excessLcDownMins(counters, scoring.crossingsDownSince, time);
	return {
		score: overallScore(counters, unreached, excess),
		unreached,
		excessLcDownMins: excess,
		maxLateness: scoring.maxLateness,
	};
}
