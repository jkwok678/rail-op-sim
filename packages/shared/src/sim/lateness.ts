import { repeatOffset } from "../railway/timetable/repeats";
import type { SimTime } from "../railway/timetable/time";
import {
	actionTime,
	isStartAction,
	type Service,
} from "../railway/timetable/types";
import type { RunnerContext } from "./timetable";
import type { LogLine, MaxLateness, ScoringBasis, WorkingRef } from "./types";

export const NO_MAX_LATENESS: MaxLateness = { mins: 0, line: null };

export const emptyScoring = (): ScoringBasis => ({
	unreached: { count: 0, bookedSum: 0 },
	crossingsDownSince: [],
	maxLateness: NO_MAX_LATENESS,
});

const takenCache = new WeakMap<
	readonly WorkingRef[],
	{ size: number; keys: Set<string> }
>();

/** why: the list only grows, so each call adds just the repeats taken since the last, as this runs with every view. */
function takenKeys(list: readonly WorkingRef[]): ReadonlySet<string> {
	const cached = takenCache.get(list) ?? { size: 0, keys: new Set<string>() };
	for (const w of list.slice(cached.size))
		cached.keys.add(`${w.ref}#${w.repeat}`);
	cached.size = list.length;
	takenCache.set(list, cached);
	return cached.keys;
}

function addUnreachedFrom(
	total: ScoringBasis["unreached"],
	service: Service,
	repeat: number,
	fromIndex: number,
	now: SimTime,
): void {
	const offset = repeatOffset(service, repeat);
	for (const a of service.actions.slice(fromIndex)) {
		if (a.kind !== "stop" || a.arrive === undefined) continue;
		const booked = a.arrive + offset;
		if (booked < now) {
			total.count++;
			total.bookedSum += booked;
		}
	}
}

function addRunningUnreached(
	total: ScoringBasis["unreached"],
	{ state, services }: RunnerContext,
): void {
	for (const train of state.trains) {
		const w = train.working;
		// why: RailOS leaves out every later arrival of a train standing at a stop, not only the one it is at.
		if (w.done || train.status === "dwelling") continue;
		const service = services.get(w.ref);
		if (service)
			addUnreachedFrom(total, service, w.repeat, w.index, state.time);
	}
}

function addBookedBefore(
	total: ScoringBasis["unreached"],
	service: Service,
	repeat: number,
	now: SimTime,
): void {
	const offset = repeatOffset(service, repeat);
	for (const a of service.actions) {
		const arrive = a.kind === "stop" ? a.arrive : undefined;
		const depart = a.kind === "stop" ? a.depart : undefined;
		// why: RailOS stops at the first booked time still ahead, so a stop is counted only once its departure has passed as well.
		const ahead = [actionTime(a), arrive, depart].some(
			(t) => t !== null && t !== undefined && t + offset > now,
		);
		if (ahead) break;
		if (arrive !== undefined && arrive + offset < now) {
			total.count++;
			total.bookedSum += arrive + offset;
		}
	}
}

function addPendingUnreached(
	total: ScoringBasis["unreached"],
	{ state, services }: RunnerContext,
): void {
	for (const run of state.runs) {
		if (run.status !== "pending") continue;
		const service = services.get(run.ref);
		if (service) addBookedBefore(total, service, run.repeat, state.time);
	}
}

function takeoverStart(
	service: Service,
): { time: SimTime; from: number } | null {
	const first = service.actions[0];
	if (!first || !isStartAction(first) || first.kind === "startNew") return null;
	// why: a shuttle's first repeat is the train RailOS creates, and has a run.
	return { time: first.time, from: first.kind === "startNewShuttle" ? 1 : 0 };
}

type RunState = Pick<RunnerContext, "state" | "services">;

export interface ServiceRepeat {
	service: Service;
	repeat: number;
}

function takeoversDue(
	service: Service,
	taken: ReadonlySet<string>,
	now: SimTime,
): ServiceRepeat[] {
	const start = takeoverStart(service);
	if (!start) return [];
	const due: ServiceRepeat[] = [];
	const repeats = 1 + (service.repeat?.count ?? 0);
	for (let repeat = start.from; repeat < repeats; repeat++) {
		// why: later repeats start later still, so RailOS stops at the first one not yet due.
		if (start.time + repeatOffset(service, repeat) > now) break;
		if (!taken.has(`${service.ref}#${repeat}`)) due.push({ service, repeat });
	}
	return due;
}

/** why: a service that takes over a train has no run, so RailOS's not-started check is made from what was taken over. A session saved before that was kept cannot say, so it counts none of them. */
export function overdueTakeovers({
	state,
	services,
}: RunState): ServiceRepeat[] {
	const taken = state.takenOver && takenKeys(state.takenOver);
	if (!taken) return [];
	return [...services.values()].flatMap((service) =>
		takeoversDue(service, taken, state.time),
	);
}

function addTakeoverUnreached(
	total: ScoringBasis["unreached"],
	ctx: RunState,
): void {
	for (const { service, repeat } of overdueTakeovers(ctx)) {
		addBookedBefore(total, service, repeat, ctx.state.time);
	}
}

/**
 * why: RailOS `CalcOperatingAndNotStartedTrainLateness`. Arrivals booked before
 * now that have not happened. Worked out from the state when a view is sent, and never stored.
 */
function unreachedArrivals(ctx: RunnerContext): ScoringBasis["unreached"] {
	const total: ScoringBasis["unreached"] = { count: 0, bookedSum: 0 };
	addRunningUnreached(total, ctx);
	addPendingUnreached(total, ctx);
	addTakeoverUnreached(total, ctx);
	return total;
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

/**
 * why: the log only grows, so each call reads just the lines added since the
 * last. `carried` is the greatest of the lines a resumed session no longer holds.
 */
export function trackMaxLateness(
	lines: readonly LogLine[],
	carried: MaxLateness = NO_MAX_LATENESS,
): () => MaxLateness {
	let found = carried;
	let scanned = 0;
	return () => {
		found = scanMaxLateness(found, lines.slice(scanned));
		scanned = lines.length;
		return found;
	};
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
