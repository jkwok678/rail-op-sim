import { repeatHeadcode, repeatOffset } from "./repeats";
import { readStopTimes, type StopTimes } from "./stopTimes";
import type { SimTime } from "./time";
import {
	type Action,
	type ActionOf,
	actionTime,
	type Cell,
	type Service,
	type ServiceRef,
	type Timetable,
} from "./types";

/** why: a stop is known by its name, and a train that starts or leaves elsewhere only by its cell. */
export type Place = string | Cell;

/** why: a shuttle's links lead to another run, so the reference alone does not say which train is meant. */
interface LinkedRun {
	ref: ServiceRef;
	run: number;
	headcode: string;
}

export interface WorkingEvent {
	action: Action;
	actionIndex: number;
	/** why: null only for `finishRemainHere`, which has none, and a stop still without one. */
	time: SimTime | null;
	/** why: null for an action that is not a stop. */
	stopTimes: StopTimes | null;
	/** why: null when a train may leave by any of several exits, or nothing says where it came from. */
	place: Place | null;
	/** why: the train this one comes from, becomes, joins or divides into, in that run. */
	linked: LinkedRun | null;
}

/** why: a stop holds the train until its departure, so that is when it ends. */
export const eventEndTime = ({
	time,
	stopTimes,
}: WorkingEvent): SimTime | null => stopTimes?.depart ?? time;

/** why: one run of one service, with the times and headcodes the signaller sees rather than those of the first run. */
export interface Working {
	service: Service;
	/** why: 0 is the service itself and 1 its first repeat, as `repeatOffset` counts them. */
	run: number;
	headcode: string;
	events: WorkingEvent[];
}

type ServicesByRef = ReadonlyMap<ServiceRef, Service>;

const lastRunOf = (service: Service | undefined): number =>
	service?.repeat?.count ?? 0;

interface RunContext {
	run: number;
	lastRun: number;
	services: ServicesByRef;
}

type Link = { ref: ServiceRef; run: number } | null;

type LinkReaders = {
	[K in Action["kind"]]: (action: ActionOf<K>, context: RunContext) => Link;
};

const noLink = (): Link => null;

/** why: a shuttle's two services take turns, so each run starts from the other's run before and finishes into its run after. */
const LINK_READERS: LinkReaders = {
	startNew: noLink,
	startFromSplit: (a, { run }) => ({ ref: a.fromRef, run }),
	startNewService: (a, { run }) => ({ ref: a.fromRef, run }),
	startNewShuttle: (a, { run }) =>
		run === 0 ? null : { ref: a.otherRef, run: run - 1 },
	startShuttle: (a, { run }) =>
		run === 0 ? { ref: a.fromRef, run: 0 } : { ref: a.otherRef, run: run - 1 },
	startFromShuttle: (a, { services }) => ({
		ref: a.fromRef,
		run: lastRunOf(services.get(a.fromRef)),
	}),
	stop: noLink,
	pass: noLink,
	changeDirection: noLink,
	frontSplit: (a, { run }) => ({ ref: a.newRef, run }),
	rearSplit: (a, { run }) => ({ ref: a.newRef, run }),
	joinedBy: (a, { run }) => ({ ref: a.otherRef, run }),
	changeDescription: noLink,
	changeMaxSpeed: noLink,
	finishNewService: (a, { run }) => ({ ref: a.nextRef, run }),
	finishJoin: (a, { run }) => ({ ref: a.otherRef, run }),
	finishToShuttle: (a) => ({ ref: a.nextRef, run: 0 }),
	finishRemainHere: noLink,
	finishExit: noLink,
	finishShuttleRemainHere: (a, { run, lastRun }) =>
		run === lastRun ? null : { ref: a.otherRef, run: run + 1 },
	finishShuttleNewService: (a, { run, lastRun }) =>
		run === lastRun
			? { ref: a.nextRef, run: 0 }
			: { ref: a.otherRef, run: run + 1 },
};

function readLink<K extends Action["kind"]>(
	kind: K,
	action: ActionOf<K>,
	context: RunContext,
): Link {
	return LINK_READERS[kind](action, context);
}

function linkedRun(action: Action, context: RunContext): LinkedRun | null {
	const link = readLink(action.kind, action, context);
	if (!link) return null;
	const service = context.services.get(link.ref);
	return {
		...link,
		headcode: service ? repeatHeadcode(service, link.run) : link.ref.slice(-4),
	};
}

function formedRef(action: Action): ServiceRef | null {
	if ("newRef" in action) return action.newRef;
	return "nextRef" in action ? action.nextRef : null;
}

interface Course {
	places: (Place | null)[];
	stopTimes: (StopTimes | null)[];
}

/** why: many actions name no place, and a service can take over a train without naming a stop, so the place is followed back through the services before it. Whether a lone time is an arrival depends on that place, so the two are read together. */
class CourseReader {
	private readonly found = new Map<Service, Course>();

	constructor(private readonly services: ServicesByRef) {}

	courseOf(service: Service): Course {
		const known = this.found.get(service);
		if (known) return known;
		// why: two services that each take over from the other would be followed for ever.
		this.found.set(service, { places: [], stopTimes: [] });
		const [start] = service.actions;
		const takenOverAt =
			start && "fromRef" in start
				? this.handedOver(start.fromRef, service)
				: null;
		const station = typeof takenOverAt === "string" ? takenOverAt : null;
		const stopTimes = readStopTimes(service, station);
		// why: a first stop the train is standing at says more than a cell does.
		let at = station ?? startOf(service, stopTimes) ?? takenOverAt;
		const places = service.actions.map((action): Place | null => {
			if (action.kind === "pass") return action.location;
			if (action.kind === "finishExit") {
				const [exit = null, ...others] = action.exits;
				return others.length === 0 ? exit : null;
			}
			if (action.kind === "stop") at = action.location;
			return at;
		});
		const course = { places, stopTimes };
		this.found.set(service, course);
		return course;
	}

	private handedOver(from: ServiceRef, to: Service): Place | null {
		const previous = this.services.get(from);
		if (!previous) return null;
		const at = previous.actions.findIndex((a) => formedRef(a) === to.ref);
		return this.courseOf(previous).places[at] ?? null;
	}
}

function startOf(
	{ actions }: Service,
	stopTimes: readonly (StopTimes | null)[],
): Place | null {
	const [start] = actions;
	const firstStop = actions.findIndex((a) => a.kind === "stop");
	const stop = actions[firstStop];
	// why: a train that only leaves its first stop was already standing there.
	if (stop?.kind === "stop" && stopTimes[firstStop]?.arrive === null) {
		return stop.location;
	}
	return start && "rear" in start ? start.rear : null;
}

function later(time: SimTime | null | undefined, offset: number) {
	return time == null ? null : time + offset;
}

function workingOf(
	service: Service,
	context: RunContext,
	{ places, stopTimes }: Course,
): Working {
	const offset = repeatOffset(service, context.run);
	return {
		service,
		run: context.run,
		headcode: repeatHeadcode(service, context.run),
		events: service.actions.map((action, actionIndex) => {
			const times = stopTimes[actionIndex];
			return {
				action,
				actionIndex,
				time: later(actionTime(action), offset),
				stopTimes: times
					? {
							arrive: later(times.arrive, offset),
							depart: later(times.depart, offset),
						}
					: null,
				place: places[actionIndex] ?? null,
				linked: linkedRun(action, context),
			};
		}),
	};
}

/** why: every list and check made from a timetable needs its repeats written out, so they share one reading of times, places and links. */
export function workingsOf({ services }: Timetable): Working[] {
	const byRef = new Map<ServiceRef, Service>();
	for (const service of services) {
		if (!byRef.has(service.ref)) byRef.set(service.ref, service);
	}
	const reader = new CourseReader(byRef);
	return services.flatMap((service) => {
		const lastRun = lastRunOf(service);
		const course = reader.courseOf(service);
		return Array.from({ length: lastRun + 1 }, (_, run) =>
			workingOf(service, { run, lastRun, services: byRef }, course),
		);
	});
}
