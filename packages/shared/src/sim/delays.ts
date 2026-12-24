import type { SimTime } from "../railway/timetable/time";
import type { DisruptionLevel } from "./disruptions";
import type { PerformanceLog } from "./log";
import { announce } from "./messages";
import { randomBelow } from "./random";
import type { CommandResult, SimState, Train } from "./types";

interface DelayContext {
	state: SimState;
	log: PerformanceLog;
}

const DRAWS = 10_000;
const CHANCES = {
	minor: { cutoff: 2000, factor: 1.5 },
	moderate: { cutoff: 3000, factor: 3 },
	major: { cutoff: 3500, factor: 6 },
} as const satisfies Record<Exclude<DisruptionLevel, "none">, object>;

/** why: RailOS leaves this long after a delay to any train before the next. */
const GAP_S = 5 * 60;
const MIN_DELAY_S = 60;
/** why: a delay this long gets one of the reasons below, and a shorter one is always a minor problem. */
const LONG_DELAY_MINS = 10;

/** why: word for word from RailOS (`TrainUnit.cpp:931`), so its players read the same log. */
const REASONS = [
	"a driver is awaited",
	"a guard is awaited",
	"of a medical emergency",
	"of a technical problem",
	"of a security issue",
	"of a safety issue",
	"of a disturbance",
	"a train crew member has been taken ill",
	"the driver has been taken ill",
	"the guard has been taken ill",
	"a report has been received concerning safety",
	"a shoe has been lost under the train",
	"of a reported theft",
	"of an incident involving an animal",
	"some luggage has been lost under the train",
	"a minor repair is needed",
	"a suspicious object has to be dealt with safely",
	"a door is stuck open",
	"additional stock has to be attached",
	"a security alert",
	"of a train fault",
	"of an operating incident",
	"safety checks are required",
	"of a shortage of on train crew",
] as const;

const SELECTED: Record<DisruptionLevel, string> = {
	none: "No random delays selected",
	minor: "Minor random delays selected",
	moderate: "Moderate random delays selected",
	major: "Major random delays selected",
};

export function setDelayMode(
	{ state, log }: DelayContext,
	mode: DisruptionLevel,
): CommandResult {
	if (mode !== state.delayMode) {
		state.delayMode = mode;
		log.info(state.time, SELECTED[mode]);
	}
	return { ok: true };
}

export const wholeMinutes = (seconds: number): number =>
	Math.floor(seconds / 60);

function drawDelay(state: SimState): number {
	if (state.delayMode === "none") return 0;
	const { cutoff, factor } = CHANCES[state.delayMode];
	const r = randomBelow(state.random, DRAWS);
	if (r === 0 || r >= cutoff) return 0;
	// why: browsers may differ in the last digits of a logarithm, and a replay must not.
	const seconds = Math.round(60 * factor * Math.log(cutoff / r));
	const tooSoon =
		state.lastDelayAt !== null && state.time <= state.lastDelayAt + GAP_S;
	return seconds < MIN_DELAY_S || tooSoon ? 0 : seconds;
}

function reasonFor(state: SimState, mins: number): string {
	if (mins === 1) return "of a minor technical issue";
	if (mins < LONG_DELAY_MINS) return "of a minor problem";
	return REASONS[randomBelow(state.random, REASONS.length)] ?? REASONS[0];
}

function report(
	ctx: DelayContext,
	train: Train,
	location: string,
	extraS: number,
): void {
	const mins = wholeMinutes(extraS);
	if (mins < 1) return;
	ctx.state.lastDelayAt = ctx.state.time;
	const screen = `${train.headcode} delayed at ${location} by ${mins} ${mins === 1 ? "minute" : "minutes"}`;
	const text = `${screen} because ${reasonFor(ctx.state, mins)}`;
	announce(ctx, { level: "warning", text, screen });
}

export interface BookedStop {
	location: string;
	/** why: null for a train that started here, which RailOS never delays. */
	arrivedAt: SimTime | null;
	booked: SimTime;
	dwell: number;
	/** why: when it could leave with no new delay. */
	releaseAt: SimTime;
}

/**
 * why: RailOS `TrainUnit.cpp:926-1077`. The time booked at the stop is taken
 * off both the new delay and the one the train brought with it, so most draws
 * come to nothing. Gives when the train may leave, and must be called once a stop.
 */
export function delayDeparture(
	ctx: DelayContext,
	train: Train,
	{ location, arrivedAt, booked, dwell, releaseAt }: BookedStop,
): SimTime {
	if (arrivedAt === null) {
		train.delayS = 0;
		return releaseAt;
	}
	// why: the clock drifts by tiny fractions, which would turn four minutes into three when cut to whole ones.
	const stand = Math.round(Math.max(booked - arrivedAt, dwell));
	const drawn = drawDelay(ctx.state);
	const delay = drawn < stand ? 0 : drawn - stand;
	const carried = Math.max(0, train.delayS - stand);
	const extra = Math.max(0, delay - carried);
	const release = Math.max(releaseAt, train.working.lastActionAt + extra);
	train.delayS = Math.min(carried + extra, Math.round(release - booked));
	report(ctx, train, location, Math.min(extra, train.delayS));
	return release;
}

/** why: added only as a train departs, or it could be more than the lateness it is taken off. */
export function countDelay({ state }: DelayContext, train: Train): void {
	const { counters } = state;
	// why: adding thirds of a minute can fall just short of a whole one, so the sum is kept to whole seconds.
	counters.randomDelayMins =
		(Math.round(counters.randomDelayMins * 60) + train.delayS) / 60;
}
