import type { SimTime } from "../railway/timetable/time";
import { actionTime } from "../railway/timetable/types";
import { type RunnerContext, repeatOffset } from "./timetable";
import type { LogLine, MaxLateness, ScoringBasis } from "./types";

export const NO_MAX_LATENESS: MaxLateness = { mins: 0, line: null };

export const emptyScoring = (): ScoringBasis => ({
	unreached: { count: 0, bookedSum: 0 },
	crossingsDownSince: [],
	maxLateness: NO_MAX_LATENESS,
});

/**
 * why: RailOS `CalcOperatingAndNotStartedTrainLateness`. Arrivals booked before
 * now that have not happened. Worked out from the state when a view is sent, and never stored.
 */
function unreachedArrivals(ctx: RunnerContext): ScoringBasis["unreached"] {
	const { state, services } = ctx;
	const now = state.time;
	let count = 0;
	let bookedSum = 0;
	for (const train of state.trains) {
		const w = train.working;
		// why: RailOS leaves out every later arrival of a train standing at a stop, not only the one it is at.
		if (w.done || train.status === "dwelling") continue;
		const service = services.get(w.ref);
		if (!service) continue;
		const offset = repeatOffset(service, w.repeat);
		for (const a of service.actions.slice(w.index)) {
			if (a.kind !== "stop" || a.arrive === undefined) continue;
			if (a.arrive + offset < now) {
				count++;
				bookedSum += a.arrive + offset;
			}
		}
	}
	for (const run of state.runs) {
		if (run.status !== "pending") continue;
		const service = services.get(run.ref);
		if (!service) continue;
		const offset = repeatOffset(service, run.repeat);
		for (const a of service.actions) {
			const arrive = a.kind === "stop" ? a.arrive : undefined;
			const depart = a.kind === "stop" ? a.depart : undefined;
			// why: RailOS stops at the first booked time still ahead, so a stop is counted only once its departure has passed as well.
			const ahead = [actionTime(a), arrive, depart].some(
				(t) => t !== null && t !== undefined && t + offset > now,
			);
			if (ahead) break;
			if (arrive !== undefined && arrive + offset < now) {
				count++;
				bookedSum += arrive + offset;
			}
		}
	}
	return { count, bookedSum };
}

/** why: the barriers' spells so far are in the counters; these are the ones still going when the summary is read. */
function crossingsDownSince(ctx: RunnerContext): SimTime[] {
	return ctx.state.crossings.flatMap((c) =>
		c.barriers === "down" ? [c.downSince] : [],
	);
}

/**
 * why: RailOS `CalculateMaxLateness` reads its own log back. A single minute
 * only counts while nothing later has been found, and a tie keeps the first line.
 */
export function scanMaxLateness(
	found: MaxLateness,
	lines: readonly LogLine[],
): MaxLateness {
	let { mins, line } = found;
	for (const { text } of lines) {
		if (mins === 0 && text.length > 14 && text.endsWith("minute late")) {
			mins = 1;
			line = text;
			continue;
		}
		if (text.length <= 25) continue;
		const late = /(\d+) minutes late$/.exec(text)?.[1];
		if (late !== undefined && Number(late) > mins) {
			mins = Number(late);
			line = text;
		}
	}
	return mins === found.mins && line === found.line ? found : { mins, line };
}

export function scoringBasis(
	ctx: RunnerContext,
	maxLateness: MaxLateness,
): ScoringBasis {
	return {
		unreached: unreachedArrivals(ctx),
		crossingsDownSince: crossingsDownSince(ctx),
		maxLateness,
	};
}
