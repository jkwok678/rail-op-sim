import { applyPatch } from "../../util/patch";
import { entriesOf, type TimetableEntry, withEntries } from "./entries";
import { repeatHeadcode, repeatOffset } from "./repeats";
import { uniqueRef } from "./serviceRefs";
import { shiftAction } from "./shiftService";
import type { SimTime } from "./time";
import {
	type Action,
	type ActionOf,
	actionTime,
	createsTrain,
	type Service,
	type ServiceRef,
	type Timetable,
} from "./types";

export interface RepeatGroup {
	/** why: the service asked for comes first. */
	services: Service[];
	/** why: services that only feed the shuttle or take over from it. They run once, so they are not expanded, but their links change. */
	edges: Service[];
	/** why: a linked service with other repeats leaves some runs without a partner, so nothing can be expanded. RailOS calls such a timetable invalid. */
	mismatch: Service | null;
	/** why: how many services the group becomes. */
	total: number;
}

interface Link {
	ref: ServiceRef;
	edge?: true;
}

function linksOf(action: Action): Link[] {
	switch (action.kind) {
		case "startShuttle":
			return [{ ref: action.fromRef, edge: true }, { ref: action.otherRef }];
		case "finishShuttleNewService":
			return [{ ref: action.nextRef, edge: true }, { ref: action.otherRef }];
		case "startFromSplit":
		case "startNewService":
			return [{ ref: action.fromRef }];
		case "frontSplit":
		case "rearSplit":
			return [{ ref: action.newRef }];
		case "finishNewService":
			return [{ ref: action.nextRef }];
		case "startNewShuttle":
		case "finishShuttleRemainHere":
		case "joinedBy":
		case "finishJoin":
			return [{ ref: action.otherRef }];
		default:
			return [];
	}
}

const repeatsAlike = (a: Service, b: Service): boolean =>
	a.repeat?.intervalMinutes === b.repeat?.intervalMinutes &&
	a.repeat?.headcodeIncrement === b.repeat?.headcodeIncrement &&
	a.repeat?.count === b.repeat?.count;

/** why: in a valid timetable both ends of a link name each other, so following each service's own links goes both ways. Null when the service does not repeat. */
export function repeatGroup(
	timetable: Timetable,
	ref: ServiceRef,
): RepeatGroup | null {
	const byRef = new Map(timetable.services.map((s) => [s.ref, s]));
	const first = byRef.get(ref);
	if (!first?.repeat) return null;
	const services = new Set([first]);
	const edges = new Set<Service>();
	let mismatch: Service | null = null;
	// why: a Set also visits what is added to it while it is being read.
	for (const service of services) {
		for (const link of service.actions.flatMap(linksOf)) {
			const linked = byRef.get(link.ref);
			if (!linked) continue;
			if (link.edge) edges.add(linked);
			else if (repeatsAlike(linked, first)) services.add(linked);
			else mismatch ??= linked;
		}
	}
	return {
		services: [...services],
		edges: [...edges],
		mismatch,
		total: services.size * (1 + first.repeat.count),
	};
}

/** why: every new reference is settled before any link is written, so the two ends of a link cannot disagree. Indexed by run. */
function newRefs(
	timetable: Timetable,
	group: readonly Service[],
	lastRun: number,
): ReadonlyMap<ServiceRef, ServiceRef[]> {
	const taken = new Set(timetable.services.map((s) => s.ref));
	const nextPrefix = new Map<ServiceRef, number>();
	const refs = new Map<ServiceRef, ServiceRef[]>();
	for (const service of group) {
		const named = [service.ref];
		for (let run = 1; run <= lastRun; run++) {
			const wanted = service.ref.slice(0, -4) + repeatHeadcode(service, run);
			const ref = uniqueRef(wanted, taken, nextPrefix);
			taken.add(ref);
			named.push(ref);
		}
		refs.set(service.ref, named);
	}
	return refs;
}

interface Runs {
	last: number;
	refOf: (ref: ServiceRef, run: number) => ServiceRef;
	finishTime: (ref: ServiceRef, run: number) => SimTime | null;
}

function runsOf(timetable: Timetable, group: readonly Service[]): Runs {
	const last = group[0]?.repeat?.count ?? 0;
	const refs = newRefs(timetable, group, last);
	const finishes = new Map(group.map((s) => [s.ref, s]));
	return {
		last,
		refOf: (ref, run) => refs.get(ref)?.[run] ?? ref,
		finishTime: (ref, run) => {
			const service = finishes.get(ref);
			const finish = service?.actions.at(-1);
			const time = finish ? actionTime(finish) : null;
			return service && time !== null
				? time + repeatOffset(service, run)
				: null;
		},
	};
}

const warningOf = ({ warning }: Action) => (warning ? { warning } : {});

/** why: a shuttle's own times may be a few seconds apart, but both ends of an ordinary link must match. The train changes over at the finish, so that time is kept. */
const takeOver = (
	action: ActionOf<"startNewShuttle" | "startShuttle" | "startFromShuttle">,
	from: ServiceRef,
	run: number,
	runs: Runs,
): Action => ({
	kind: "startNewService",
	time: runs.finishTime(from, run) ?? action.time,
	fromRef: runs.refOf(from, run),
	...warningOf(action),
});

function handOver(
	action: ActionOf<
		"finishToShuttle" | "finishShuttleRemainHere" | "finishShuttleNewService"
	>,
	nextRef: ServiceRef,
): Action {
	const { time } = action;
	return { kind: "finishNewService", time, nextRef, ...warningOf(action) };
}

/** why: a shuttle is one train going round, so each outward run after the first takes over from the return run before it. */
function withoutShuttle(action: Action, run: number, runs: Runs): Action {
	switch (action.kind) {
		case "startNewShuttle": {
			const { time, rear, front, otherRef } = action;
			return run === 0
				? { kind: "startNew", time, rear, front, ...warningOf(action) }
				: takeOver(action, otherRef, run - 1, runs);
		}
		case "startShuttle":
			return run === 0
				? takeOver(action, action.fromRef, 0, runs)
				: takeOver(action, action.otherRef, run - 1, runs);
		case "finishShuttleRemainHere":
			// why: a train that stays here has no booked time, and RailOS allows no warning on it.
			return run === runs.last
				? { kind: "finishRemainHere" }
				: handOver(action, runs.refOf(action.otherRef, run + 1));
		case "finishShuttleNewService":
			return run === runs.last
				? handOver(action, action.nextRef)
				: handOver(action, runs.refOf(action.otherRef, run + 1));
		default:
			return action;
	}
}

function relinked(action: Action, run: number, { refOf }: Runs): Action {
	switch (action.kind) {
		case "startFromSplit":
		case "startNewService":
			return { ...action, fromRef: refOf(action.fromRef, run) };
		case "frontSplit":
		case "rearSplit":
			return { ...action, newRef: refOf(action.newRef, run) };
		case "joinedBy":
		case "finishJoin":
			return { ...action, otherRef: refOf(action.otherRef, run) };
		case "finishNewService":
			return { ...action, nextRef: refOf(action.nextRef, run) };
		default:
			return action;
	}
}

function serviceForRun(service: Service, run: number, runs: Runs): Service {
	const offset = repeatOffset(service, run);
	const actions = service.actions.map((action) => {
		const shifted = shiftAction(action, offset);
		const plain = withoutShuttle(shifted, run, runs);
		return plain === shifted ? relinked(shifted, run, runs) : plain;
	});
	const [start] = actions;
	// why: a later run of a shuttle takes over the first run's train, so figures of its own would be ignored.
	const takesOver = run > 0 && start !== undefined && !createsTrain(start);
	return applyPatch(service, {
		ref: runs.refOf(service.ref, run),
		actions,
		repeat: undefined,
		...(takesOver && { train: undefined }),
	});
}

function relinkedEdge(
	edge: Service,
	group: ReadonlySet<ServiceRef>,
	runs: Runs,
): Service {
	const actions = edge.actions.map((action): Action => {
		if (action.kind === "finishToShuttle" && group.has(action.nextRef)) {
			return handOver(action, action.nextRef);
		}
		if (action.kind === "startFromShuttle" && group.has(action.fromRef)) {
			return takeOver(action, action.fromRef, runs.last, runs);
		}
		return action;
	});
	return { ...edge, actions };
}

/** why: where a service stands in the list decides which waiting train comes on first, so its runs take its place, under the same heading. */
function replaceServices(
	timetable: Timetable,
	replacements: ReadonlyMap<Service, readonly Service[]>,
): Timetable {
	return withEntries(
		timetable,
		entriesOf(timetable).flatMap((entry): TimetableEntry[] => {
			const runs =
				entry.kind === "service" ? replacements.get(entry.service) : undefined;
			return runs?.map((service) => ({ kind: "service", service })) ?? [entry];
		}),
	);
}

/** why: gives back the timetable it was given when the service cannot be expanded. */
export function expandRepeats(
	timetable: Timetable,
	ref: ServiceRef,
): Timetable {
	const group = repeatGroup(timetable, ref);
	if (!group || group.mismatch) return timetable;
	const runs = runsOf(timetable, group.services);
	const refs = new Set(group.services.map((s) => s.ref));
	const replacements = new Map<Service, Service[]>();
	for (const edge of group.edges) {
		replacements.set(edge, [relinkedEdge(edge, refs, runs)]);
	}
	for (const service of group.services) {
		replacements.set(
			service,
			Array.from({ length: runs.last + 1 }, (_, run) =>
				serviceForRun(service, run, runs),
			),
		);
	}
	return replaceServices(timetable, replacements);
}
