import { startsStanding } from "../stopTimes";
import type { SimTime } from "../time";
import type { Action, ServiceRef } from "../types";
import {
	eventEndTime,
	type Place,
	type Working,
	type WorkingEvent,
} from "../workings";

export interface PresentTrain {
	ref: ServiceRef;
	/** why: 0 is the service itself and 1 its first repeat. */
	run: number;
	remainsHere: boolean;
}

/** why: RailOS repeats its line for every minute. One row covers all the minutes with the same trains. */
export interface OccupancyRow {
	location: string;
	from: SimTime;
	/** why: the last minute they are all there, so it equals `from` when they meet for one minute. */
	to: SimTime;
	trains: PresentTrain[];
	/** why: null when the railway has no track with this name, so there is nothing to compare with. */
	platforms: number | null;
	overfull: boolean;
}

export type LocationOf = (place: Place | null) => string | null;

/** why: both ends are counted in whole minutes and included, as RailOS compares times. */
interface Visit {
	working: Working;
	location: string;
	from: number;
	to: number;
	remainsHere: boolean;
}

function groupBy<T, K>(
	items: readonly T[],
	keyOf: (item: T) => K,
): Map<K, T[]> {
	const groups = new Map<K, T[]>();
	for (const item of items) {
		const group = groups.get(keyOf(item));
		if (group) group.push(item);
		else groups.set(keyOf(item), [item]);
	}
	return groups;
}

export const minuteOf = (time: SimTime): number => Math.floor(time / 60);

class RunVisits {
	readonly visits: Visit[] = [];
	private standing: Visit | null = null;

	constructor(
		readonly working: Working,
		readonly lastMinute: number,
	) {}

	arrive(location: string | null, at: number): void {
		// why: a service that takes over a train can book a stop where the train already stands.
		if (this.standing?.location === location) {
			this.wait(at);
			return;
		}
		this.standing = null;
		if (location === null) return;
		this.standing = {
			working: this.working,
			location,
			from: at,
			to: at,
			remainsHere: false,
		};
		this.visits.push(this.standing);
	}

	wait(until: number): void {
		if (this.standing) this.standing.to = until;
	}

	depart(location: string, at: number): void {
		if (this.standing?.location !== location) this.arrive(location, at);
		this.wait(at);
		this.standing = null;
	}

	passThrough(location: string | null, at: number): void {
		this.arrive(location, at);
		this.standing = null;
	}

	/** why: the train is counted under its next service from that minute, so it must not be under this one too. */
	handOver(location: string | null, at: number): void {
		const last = this.visits.at(-1);
		if (last && last.location === location) last.to = at - 1;
	}

	remain(location: string | null): void {
		const last = this.visits.at(-1);
		if (!last || last.location !== location) return;
		last.to = this.lastMinute;
		last.remainsHere = true;
	}
}

type Step = (
	run: RunVisits,
	event: WorkingEvent,
	location: string | null,
	minute: number,
) => void;

const start: Step = (run, _event, location, minute) =>
	startsStanding(run.working.service)
		? run.arrive(location, minute)
		: run.passThrough(location, minute);

const stop: Step = (run, { stopTimes }, location) => {
	if (location === null || !stopTimes) return;
	const { arrive, depart } = stopTimes;
	if (arrive !== null) run.arrive(location, minuteOf(arrive));
	if (depart !== null) run.depart(location, minuteOf(depart));
};

const passThrough: Step = (run, _event, location, minute) =>
	run.passThrough(location, minute);

const wait: Step = (run, _event, _location, minute) => run.wait(minute);

const handOver: Step = (run, _event, location, minute) =>
	run.handOver(location, minute);

const remain: Step = (run, _event, location) => run.remain(location);

const STEPS: Record<Action["kind"], Step> = {
	startNew: start,
	startFromSplit: start,
	startNewService: start,
	startNewShuttle: start,
	startShuttle: start,
	startFromShuttle: start,
	stop,
	pass: passThrough,
	changeDirection: wait,
	frontSplit: wait,
	rearSplit: wait,
	joinedBy: wait,
	changeDescription: wait,
	changeMaxSpeed: wait,
	finishNewService: handOver,
	finishJoin: handOver,
	finishToShuttle: handOver,
	finishRemainHere: remain,
	finishExit: passThrough,
	// why: only the last run has no run to hand over to.
	finishShuttleRemainHere: (run, event, location, minute) =>
		(event.linked ? handOver : remain)(run, event, location, minute),
	finishShuttleNewService: handOver,
};

/** why: a train may leave by any of several exits, and RailOS takes the first. */
export const placeOf = ({ action, place }: WorkingEvent): Place | null =>
	action.kind === "finishExit" ? (action.exits[0] ?? null) : place;

function visitsOf(
	working: Working,
	locationOf: LocationOf,
	lastMinute: number,
): Visit[] {
	const run = new RunVisits(working, lastMinute);
	for (const event of working.events) {
		const minute = minuteOf(event.time ?? 0);
		STEPS[event.action.kind](run, event, locationOf(placeOf(event)), minute);
	}
	return run.visits.filter(({ from, to }) => from <= to);
}

function lastMinuteOf(workings: readonly Working[]): number {
	let last = 0;
	for (const { events } of workings) {
		for (const event of events) last = Math.max(last, eventEndTime(event) ?? 0);
	}
	return minuteOf(last);
}

interface Stretch {
	from: number;
	to: number;
	trains: PresentTrain[];
}

/** why: one run can visit twice in a minute, such as a pass and then an exit with the same name. */
function trainsIn(visits: readonly Visit[]): PresentTrain[] {
	const byWorking = new Map(visits.map((visit) => [visit.working, visit]));
	return [...byWorking.values()]
		.map(({ working, remainsHere }) => ({
			ref: working.service.ref,
			run: working.run,
			remainsHere,
		}))
		.sort((a, b) => a.ref.localeCompare(b.ref) || a.run - b.run);
}

function sameTrains(a: PresentTrain[], b: PresentTrain[]): boolean {
	return (
		a.length === b.length &&
		a.every((train, i) => {
			const other = b[i];
			return (
				train.ref === other?.ref &&
				train.run === other.run &&
				train.remainsHere === other.remainsHere
			);
		})
	);
}

/** why: who is there changes only when a train comes or goes, so walking those minutes alone keeps a long day quick. */
function stretchesOf(visits: readonly Visit[]): Stretch[] {
	const arrivals = groupBy(visits, (visit) => visit.from);
	const changes = new Set(visits.flatMap(({ from, to }) => [from, to + 1]));
	const minutes = [...changes].sort((a, b) => a - b);
	const stretches: Stretch[] = [];
	let present: Visit[] = [];
	minutes.forEach((from, i) => {
		present = present
			.filter((visit) => visit.to >= from)
			.concat(arrivals.get(from) ?? []);
		const to = (minutes[i + 1] ?? from + 1) - 1;
		const trains = trainsIn(present);
		const previous = stretches.at(-1);
		if (previous && sameTrains(previous.trains, trains)) previous.to = to;
		else stretches.push({ from, to, trains });
	});
	return stretches;
}

/** why: trains that only stay put would fill the rest of the day, so RailOS reports them again only when another joins them. */
function worthReporting(stretches: readonly Stretch[]): Stretch[] {
	let reported = 0;
	return stretches.filter(({ trains }) => {
		if (trains.length < 2) return false;
		const staying = trains.filter((train) => train.remainsHere).length;
		if (staying === trains.length && staying === reported) return false;
		reported = staying;
		return true;
	});
}

export function rowsByLocation<T extends { location: string }, Row>(
	items: readonly T[],
	platformCounts: ReadonlyMap<string, number>,
	rowsAt: (here: T[], location: string, platforms: number | null) => Row[],
): Row[] {
	return [...groupBy(items, (item) => item.location)]
		.sort(([a], [b]) => a.localeCompare(b))
		.flatMap(([location, here]) =>
			rowsAt(here, location, platformCounts.get(location) ?? null),
		);
}

export function crowdedStretches(
	workings: readonly Working[],
	locationOf: LocationOf,
	platformCounts: ReadonlyMap<string, number>,
): OccupancyRow[] {
	const lastMinute = lastMinuteOf(workings);
	const visits = workings.flatMap((working) =>
		visitsOf(working, locationOf, lastMinute),
	);
	return rowsByLocation(visits, platformCounts, (here, location, platforms) =>
		worthReporting(stretchesOf(here)).map(({ from, to, trains }) => ({
			location,
			from: from * 60,
			to: to * 60,
			trains,
			platforms,
			overfull: platforms !== null && trains.length > platforms,
		})),
	);
}
