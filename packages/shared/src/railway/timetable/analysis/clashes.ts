import { startsStanding } from "../stopTimes";
import type { SimTime } from "../time";
import type { ServiceRef } from "../types";
import type { Working, WorkingEvent } from "../workings";
import {
	type LocationOf,
	minuteOf,
	placeOf,
	rowsByLocation,
} from "./occupancy";

/** why: in whole minutes, where 0 means the same minute. */
export interface ClashRanges {
	arrivals: number;
	departures: number;
}

export interface ClashTrain {
	ref: ServiceRef;
	/** why: 0 is the service itself and 1 its first repeat. */
	run: number;
	time: SimTime;
	/** why: trains with one letter come from, or go to, a place in common, so they are likely to need the same line. */
	letter: string;
}

export interface ClashRow {
	location: string;
	trains: ClashTrain[];
	/** why: null for a place with no name, which has no platforms to count. */
	platforms: number | null;
	/** why: one line's trains take every platform, so it is already true when the two numbers are equal. */
	full: boolean;
}

export interface ClashCheck {
	withinMinutes: number;
	rows: ClashRow[];
}

/** why: a train's calls between two changes of direction, since after one it goes back along the line it came by. */
type Leg = string[];

interface Movement {
	working: Working;
	location: string;
	time: SimTime;
	leg: Leg;
	/** why: where in the leg it is, to tell the calls before it from those after. */
	at: number;
}

class RunMovements {
	readonly arrivals: Movement[] = [];
	readonly departures: Movement[] = [];
	private leg: Leg = [];
	private standingAt: string | null = null;

	constructor(
		private readonly working: Working,
		private readonly nameOf: LocationOf,
	) {
		for (const event of working.events) this.follow(event);
	}

	private follow(event: WorkingEvent): void {
		const { action, actionIndex, time, stopTimes } = event;
		if (action.kind === "changeDirection") this.leg = [];
		const location = this.nameOf(placeOf(event));
		if (location === null) return;
		if (actionIndex === 0) this.start(location, time);
		if (stopTimes) this.arrive(location, stopTimes.arrive);
		if (stopTimes) this.depart(location, stopTimes.depart);
		if (action.kind === "pass" || action.kind === "finishExit") {
			this.arrive(location, time);
		}
		if (action.kind === "pass") this.depart(location, time);
	}

	private start(location: string, time: SimTime | null): void {
		if (startsStanding(this.working.service)) {
			this.call(location);
			this.standingAt = location;
		} else this.depart(location, time);
	}

	private arrive(location: string, time: SimTime | null): void {
		// why: a service that takes over a train can book a stop where the train already stands.
		if (time === null || this.standingAt === location) return;
		this.arrivals.push(this.movement(location, time));
		this.standingAt = location;
	}

	private depart(location: string, time: SimTime | null): void {
		if (time === null) return;
		this.departures.push(this.movement(location, time));
		this.standingAt = null;
	}

	private movement(location: string, time: SimTime): Movement {
		this.call(location);
		const { working, leg } = this;
		return { working, location, time, leg, at: leg.length - 1 };
	}

	private call(location: string): void {
		if (this.leg.at(-1) !== location) this.leg.push(location);
	}
}

/** why: as RailOS, a group is measured from its first train, so a busy hour is not one long group. The next one starts from the last train of this one, so a close pair is never split and missed. */
function closeTogether(
	movements: readonly Movement[],
	withinMinutes: number,
): Movement[][] {
	const groups: Movement[][] = [];
	let group: Movement[] = [];
	let first = 0;
	let last = 0;
	for (const movement of movements) {
		const minute = minuteOf(movement.time);
		if (group.length > 0 && minute - first > withinMinutes) {
			groups.push(group);
			group =
				minute - last > withinMinutes
					? []
					: group.filter(({ time }) => minuteOf(time) === last);
			first = last;
		}
		if (group.length === 0) first = minute;
		last = minute;
		group.push(movement);
	}
	if (group.length > 0) groups.push(group);
	return groups;
}

/** why: one run can come twice in a group, such as a pass and then an exit with the same name, and does not clash with itself. */
function oneForEachRun(group: readonly Movement[]): Movement[] {
	const firstOf = new Map<Working, Movement>();
	for (const movement of group) {
		if (!firstOf.has(movement.working)) firstOf.set(movement.working, movement);
	}
	return [...firstOf.values()].sort(
		({ working: a }, { working: b }) =>
			a.service.ref.localeCompare(b.service.ref) || a.run - b.run,
	);
}

/** why: A to Z, then AA, as RailOS counts them. */
const letterOf = (count: number): string =>
	count === 0
		? ""
		: letterOf(Math.floor((count - 1) / 26)) +
			String.fromCharCode(65 + ((count - 1) % 26));

type CallsBeyond = (movement: Movement) => string[];

const callsBefore: CallsBeyond = ({ leg, at }) => leg.slice(0, at);
const callsAfter: CallsBeyond = ({ leg, at }) => leg.slice(at + 1);

/** why: sharing a line does not pass from train to train. As RailOS, each train without a letter gives a new one to every later train it shares with, even one that has a letter. */
function giveLetters(group: readonly Movement[], callsBeyond: CallsBeyond) {
	const lettered = group.map((movement) => {
		const calls = new Set(callsBeyond(movement));
		calls.delete(movement.location);
		return { movement, calls, count: 0 };
	});
	let count = 0;
	let largest = 0;
	lettered.forEach((train, i) => {
		if (train.count > 0) return;
		count++;
		train.count = count;
		const sharing = lettered
			.slice(i + 1)
			.filter(({ calls }) => [...calls].some((call) => train.calls.has(call)));
		for (const other of sharing) other.count = count;
		largest = Math.max(largest, sharing.length + 1);
	});
	return {
		largest,
		trains: lettered.map(({ movement, count }) => ({
			ref: movement.working.service.ref,
			run: movement.working.run,
			time: minuteOf(movement.time) * 60,
			letter: letterOf(count),
		})),
	};
}

function check(
	movements: readonly Movement[],
	withinMinutes: number,
	callsBeyond: CallsBeyond,
	platformCounts: ReadonlyMap<string, number>,
): ClashCheck {
	const inOrder = [...movements].sort((a, b) => a.time - b.time);
	const rows = rowsByLocation(
		inOrder,
		platformCounts,
		(here, location, platforms) =>
			closeTogether(here, withinMinutes)
				.map(oneForEachRun)
				.filter((group) => group.length > 1)
				.map((group) => {
					const { largest, trains } = giveLetters(group, callsBeyond);
					const full = largest >= (platforms ?? 0);
					return { location, trains, platforms, full };
				}),
	);
	return { withinMinutes, rows };
}

export function findClashes(
	workings: readonly Working[],
	nameOf: LocationOf,
	platformCounts: ReadonlyMap<string, number>,
	within: ClashRanges,
): { arrivals: ClashCheck; departures: ClashCheck } {
	const runs = workings.map((working) => new RunMovements(working, nameOf));
	return {
		arrivals: check(
			runs.flatMap((run) => run.arrivals),
			within.arrivals,
			callsBefore,
			platformCounts,
		),
		departures: check(
			runs.flatMap((run) => run.departures),
			within.departures,
			callsAfter,
			platformCounts,
		),
	};
}
