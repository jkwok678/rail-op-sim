import type { Map_ } from "../../map/map";
import { describeCell } from "../locations";
import {
	type Action,
	createsTrain,
	type Service,
	type ServiceRef,
	type Timetable,
} from "../types";
import { facesBuffers } from "./facingBuffers";

/** why: hints, not errors. A loop line really does visit a place twice without changing direction. */
export interface DirectionFinding {
	check: "startsFacingBuffers" | "changeMayBeMissing" | "changeMayBeUnneeded";
	ref: ServiceRef;
	actionIndex: number;
	/** why: null when the train is on track with no name. */
	location: string | null;
}

interface Step {
	ref: ServiceRef;
	actionIndex: number;
	action: Action;
}

/** why: one train's whole journey, through every service it runs as. */
type Sequence = Step[];

interface Visit {
	step: Step;
	location: string;
	isExit: boolean;
}

/** why: a stretch of a journey between changes of direction, starting with the change that began it. */
interface Leg {
	change: { step: Step; location: string | null } | null;
	visits: Visit[];
}

function isFollowed({ actions: [start] }: Service): boolean {
	return (
		start !== undefined &&
		createsTrain(start) &&
		!(start.kind === "startNew" && start.signallerControl)
	);
}

type Take = (ref: ServiceRef) => Service | undefined;

/** why: a service takes over from one other only, so following each once loses nothing and cannot go round for ever. */
function takeOnce(services: readonly Service[]): Take {
	const waiting = new Map<ServiceRef, Service>();
	for (const service of services) {
		if (!waiting.has(service.ref)) waiting.set(service.ref, service);
	}
	return (ref) => {
		const service = waiting.get(ref);
		waiting.delete(ref);
		return service;
	};
}

const nextRefOf = ({ actions }: Service): ServiceRef | null => {
	const last = actions.at(-1);
	return last && "nextRef" in last ? last.nextRef : null;
};

/** why: a new train, or the portion a split made, which shares the journey before it. */
interface Train {
	ref: ServiceRef;
	before: Sequence;
}

function follow(
	{ ref: first, before }: Train,
	take: Take,
): { sequence: Sequence; portions: Train[] } {
	const sequence = [...before];
	const portions: Train[] = [];
	let service = take(first);
	while (service) {
		const { ref, actions } = service;
		for (const [actionIndex, action] of actions.entries()) {
			sequence.push({ ref, actionIndex, action });
			if ("newRef" in action) {
				portions.push({ ref: action.newRef, before: [...sequence] });
			}
		}
		const next = nextRefOf(service);
		service = next === null ? undefined : take(next);
	}
	return { sequence, portions };
}

function sequencesOf(services: readonly Service[]): Sequence[] {
	const take = takeOnce(services);
	const trains: Train[] = services
		.filter(isFollowed)
		.map(({ ref }) => ({ ref, before: [] }));
	const sequences: Sequence[] = [];
	for (const train of trains) {
		const { sequence, portions } = follow(train, take);
		sequences.push(sequence);
		trains.push(...portions);
	}
	return sequences;
}

function placeOf(
	map: Map_,
	action: Action,
): { name: string | null; isExit: boolean } | null {
	if ("location" in action) return { name: action.location, isExit: false };
	if ("rear" in action) {
		const rear = describeCell(map, action.rear);
		if (rear.isExit || rear.name !== null) return rear;
		return describeCell(map, action.front);
	}
	if (action.kind !== "finishExit") return null;
	// why: a train may leave by any of several exits, and RailOS takes the first.
	const [exit] = action.exits;
	return exit ? describeCell(map, exit) : null;
}

function legsOf(map: Map_, sequence: Sequence): Leg[] {
	let leg: Leg = { change: null, visits: [] };
	const legs = [leg];
	let standing: string | null = null;
	for (const step of sequence) {
		if (step.action.kind === "changeDirection") {
			leg = { change: { step, location: standing }, visits: [] };
			if (standing !== null) {
				leg.visits.push({ step, location: standing, isExit: false });
			}
			legs.push(leg);
			continue;
		}
		const place = placeOf(map, step.action);
		if (!place) continue;
		const { name, isExit } = place;
		if (name !== null) leg.visits.push({ step, location: name, isExit });
		if (step.action.kind !== "pass") standing = isExit ? null : name;
	}
	return legs;
}

function finding(
	check: DirectionFinding["check"],
	{ ref, actionIndex }: Step,
	location: string | null,
): DirectionFinding {
	return { check, ref, actionIndex, location };
}

function facingBuffers(map: Map_, [start, next]: Sequence): DirectionFinding[] {
	if (!start || !("rear" in start.action)) return [];
	if (next?.action.kind === "changeDirection") return [];
	if (!facesBuffers(map, start.action.rear, start.action.front)) return [];
	const location = placeOf(map, start.action)?.name ?? null;
	return [finding("startsFacingBuffers", start, location)];
}

function returnIn({ visits }: Leg): Visit | null {
	for (const [i, { location }] of visits.entries()) {
		const rest = visits.slice(i + 1);
		const away = rest.findIndex((visit) => visit.location !== location);
		if (away === -1) return null;
		const back = rest.slice(away).find((visit) => visit.location === location);
		if (back) return back;
	}
	return null;
}

/** why: one missing change makes every place after it look wrong, so RailOS gives only the first. */
function missingChange(legs: readonly Leg[]): DirectionFinding[] {
	for (const leg of legs) {
		const back = returnIn(leg);
		if (back) return [finding("changeMayBeMissing", back.step, back.location)];
	}
	return [];
}

/** why: an exit can share its name with the station beside it, and leaving by it is not standing there. */
const placesAwayFrom = (location: string | null, { visits }: Leg) =>
	new Set(
		visits
			.filter((visit) => visit.isExit || visit.location !== location)
			.map((visit) => visit.location),
	);

function unneededChanges(legs: readonly Leg[]): DirectionFinding[] {
	return legs.flatMap((after, i) => {
		const before = legs[i - 1];
		if (!before || !after.change) return [];
		const { step, location } = after.change;
		const earlier = placesAwayFrom(location, before);
		const later = placesAwayFrom(location, after);
		return [...later].some((place) => earlier.has(place))
			? []
			: [finding("changeMayBeUnneeded", step, location)];
	});
}

export function checkDirections(
	{ services }: Timetable,
	map: Map_,
): DirectionFinding[] {
	// why: after a split two journeys share a past, and both would report it.
	const findings = new Map<string, DirectionFinding>();
	for (const sequence of sequencesOf(services)) {
		const legs = legsOf(map, sequence);
		for (const found of [
			...facingBuffers(map, sequence),
			...missingChange(legs),
			...unneededChanges(legs),
		]) {
			findings.set(`${found.check}\0${found.ref}\0${found.actionIndex}`, found);
		}
	}
	return [...findings.values()];
}
