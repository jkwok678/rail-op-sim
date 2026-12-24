import type {
	Action,
	ActionOf,
	Cell,
	ServiceRef,
	SimTime,
} from "@rail-op-sim/shared";
import {
	actionLocation,
	actionTime,
	allowsWarning,
	formatSimTime,
	parseSimTime,
} from "@rail-op-sim/shared";

export interface ActionKindOption {
	kind: Action["kind"];
	label: string;
	group: "Start" | "Along the way" | "Finish";
}

export const ACTION_KIND_OPTIONS: ActionKindOption[] = [
	{ kind: "startNew", label: "Start a new train", group: "Start" },
	{
		kind: "startNewService",
		label: "Take over from another service",
		group: "Start",
	},
	{ kind: "startFromSplit", label: "Start as a split portion", group: "Start" },
	{
		kind: "startNewShuttle",
		label: "Start a new shuttle train",
		group: "Start",
	},
	{ kind: "startShuttle", label: "Start shuttle from feeder", group: "Start" },
	{
		kind: "startFromShuttle",
		label: "Take over from a shuttle",
		group: "Start",
	},

	{ kind: "stop", label: "Stop at a location", group: "Along the way" },
	{ kind: "pass", label: "Pass a location", group: "Along the way" },
	{
		kind: "changeDirection",
		label: "Change direction",
		group: "Along the way",
	},
	{ kind: "frontSplit", label: "Split off the front", group: "Along the way" },
	{ kind: "rearSplit", label: "Split off the rear", group: "Along the way" },
	{ kind: "joinedBy", label: "Wait to be joined", group: "Along the way" },
	{
		kind: "changeDescription",
		label: "Change the description",
		group: "Along the way",
	},
	{
		kind: "changeMaxSpeed",
		label: "Change the maximum speed",
		group: "Along the way",
	},

	{
		kind: "finishNewService",
		label: "Hand over to a service",
		group: "Finish",
	},
	{ kind: "finishJoin", label: "Join another train", group: "Finish" },
	{ kind: "finishExit", label: "Leave the map", group: "Finish" },
	{ kind: "finishRemainHere", label: "Remain here", group: "Finish" },
	{
		kind: "finishToShuttle",
		label: "Hand over to a shuttle",
		group: "Finish",
	},
	{
		kind: "finishShuttleRemainHere",
		label: "Repeat shuttle or remain here",
		group: "Finish",
	},
	{
		kind: "finishShuttleNewService",
		label: "Repeat shuttle or hand over",
		group: "Finish",
	},
];

export const ACTION_KINDS: readonly Action["kind"][] = ACTION_KIND_OPTIONS.map(
	(option) => option.kind,
);

export const ACTION_KIND_GROUPS: ActionKindOption["group"][] = [
	"Start",
	"Along the way",
	"Finish",
];

export function actionKindLabel(kind: Action["kind"]): string {
	return ACTION_KIND_OPTIONS.find((o) => o.kind === kind)?.label ?? kind;
}

interface ActionSeed {
	time: number;
	location: string;
	fromRef: ServiceRef;
	nextRef: ServiceRef;
	otherRef: ServiceRef;
	rear: Cell;
	front: Cell;
}

/** why: a mapped type makes a kind added to the union a compile error here until it is given a seed. */
const SEEDS: { [K in Action["kind"]]: (s: ActionSeed) => ActionOf<K> } = {
	startNew: ({ time, rear, front }) => ({
		kind: "startNew",
		time,
		rear,
		front,
	}),
	startNewService: ({ time, fromRef }) => ({
		kind: "startNewService",
		time,
		fromRef,
	}),
	startFromSplit: ({ time, fromRef }) => ({
		kind: "startFromSplit",
		time,
		fromRef,
	}),
	startShuttle: ({ time, fromRef, otherRef }) => ({
		kind: "startShuttle",
		time,
		fromRef,
		otherRef,
	}),
	startFromShuttle: ({ time, fromRef }) => ({
		kind: "startFromShuttle",
		time,
		fromRef,
	}),
	startNewShuttle: ({ time, rear, front, otherRef }) => ({
		kind: "startNewShuttle",
		time,
		rear,
		front,
		otherRef,
	}),
	stop: ({ time, location }) => ({
		kind: "stop",
		location,
		arrive: time,
		depart: time,
	}),
	pass: ({ time, location }) => ({ kind: "pass", time, location }),
	changeDirection: ({ time }) => ({ kind: "changeDirection", time }),
	frontSplit: ({ time, nextRef }) => ({
		kind: "frontSplit",
		time,
		newRef: nextRef,
	}),
	rearSplit: ({ time, nextRef }) => ({
		kind: "rearSplit",
		time,
		newRef: nextRef,
	}),
	joinedBy: ({ time, otherRef }) => ({ kind: "joinedBy", time, otherRef }),
	finishJoin: ({ time, otherRef }) => ({ kind: "finishJoin", time, otherRef }),
	changeDescription: ({ time }) => ({
		kind: "changeDescription",
		time,
		description: "",
	}),
	changeMaxSpeed: ({ time }) => ({
		kind: "changeMaxSpeed",
		time,
		maxSpeedKmh: 120,
	}),
	finishNewService: ({ time, nextRef }) => ({
		kind: "finishNewService",
		time,
		nextRef,
	}),
	finishToShuttle: ({ time, nextRef }) => ({
		kind: "finishToShuttle",
		time,
		nextRef,
	}),
	finishExit: ({ time }) => ({ kind: "finishExit", time, exits: [] }),
	finishRemainHere: () => ({ kind: "finishRemainHere" }),
	finishShuttleRemainHere: ({ time, otherRef }) => ({
		kind: "finishShuttleRemainHere",
		time,
		otherRef,
	}),
	finishShuttleNewService: ({ time, nextRef, otherRef }) => ({
		kind: "finishShuttleNewService",
		time,
		nextRef,
		otherRef,
	}),
};

/** why: a fresh row is a valid action wherever that is possible, so the issue list fills as the user makes mistakes, not the moment they add a row. */
export function createAction(
	kind: Action["kind"],
	options: {
		time?: number | undefined;
		location?: string | undefined;
		otherRef?: ServiceRef | undefined;
		cell?: Cell | undefined;
	} = {},
): Action {
	const cell = options.cell ?? { gx: 0, gy: 0 };
	const ref = options.otherRef ?? "";
	return SEEDS[kind]({
		time: options.time ?? parseSimTime("06:00"),
		location: options.location ?? "",
		fromRef: ref,
		nextRef: ref,
		otherRef: ref,
		rear: cell,
		front: { gx: cell.gx + 1, gy: cell.gy },
	});
}

/** why: a join names the train it meets and a shuttle the service it takes turns with, so one is never right for the other. */
const partnerFor = (action: Action, kind: Action["kind"]): ServiceRef =>
	"otherRef" in action &&
	(action.kind === "finishJoin") === (kind === "finishJoin")
		? action.otherRef
		: "";

/** why: the author is correcting the kind, so whatever the new one also has a place for is kept. */
export function changeActionKind(
	action: Action,
	kind: Action["kind"],
	timeBefore: SimTime | null,
): Action {
	const cells =
		"rear" in action
			? { rear: action.rear, front: action.front }
			: { rear: { gx: 0, gy: 0 }, front: { gx: 1, gy: 0 } };
	const changed = SEEDS[kind]({
		time: actionTime(action) ?? timeBefore ?? parseSimTime("06:00"),
		location: actionLocation(action) ?? "",
		fromRef: "fromRef" in action ? action.fromRef : "",
		nextRef: "nextRef" in action ? action.nextRef : "",
		otherRef: partnerFor(action, kind),
		...cells,
	});
	return action.warning && allowsWarning(changed)
		? { ...changed, warning: true }
		: changed;
}

const timed = (time: number, text: string): string =>
	`${formatSimTime(time)} ${text}`;

const DESCRIBERS: {
	[K in Action["kind"]]: ((a: ActionOf<K>) => string) | undefined;
} = {
	stop: (a) => {
		const times = [a.arrive, a.depart]
			.filter((t): t is number => t !== undefined)
			.map((t) => formatSimTime(t))
			.join("–");
		return `${times} ${a.location || "(nowhere)"}`.trim();
	},
	pass: (a) => timed(a.time, `pass ${a.location || "(nowhere)"}`),
	changeDirection: undefined,
	startNew: (a) => timed(a.time, `new train at (${a.rear.gx}, ${a.rear.gy})`),
	startNewService: (a) => timed(a.time, `from ${a.fromRef || "—"}`),
	startFromSplit: (a) => timed(a.time, `from ${a.fromRef || "—"}`),
	startNewShuttle: (a) => timed(a.time, `shuttle ↔ ${a.otherRef || "—"}`),
	startShuttle: (a) =>
		timed(a.time, `shuttle from ${a.fromRef || "—"} ↔ ${a.otherRef || "—"}`),
	startFromShuttle: (a) => timed(a.time, `from shuttle ${a.fromRef || "—"}`),
	frontSplit: (a) => timed(a.time, `split → ${a.newRef || "—"}`),
	rearSplit: (a) => timed(a.time, `split → ${a.newRef || "—"}`),
	joinedBy: (a) => timed(a.time, `joined by ${a.otherRef || "—"}`),
	finishJoin: (a) => timed(a.time, `join ${a.otherRef || "—"}`),
	finishNewService: (a) => timed(a.time, `→ ${a.nextRef || "—"}`),
	finishToShuttle: (a) => timed(a.time, `→ shuttle ${a.nextRef || "—"}`),
	finishExit: (a) =>
		timed(
			a.time,
			`exit ${a.exits.map((c) => `(${c.gx}, ${c.gy})`).join(" or ") || "—"}`,
		),
	finishRemainHere: () => "remain here",
	finishShuttleRemainHere: (a) =>
		timed(a.time, `shuttle ↔ ${a.otherRef || "—"}`),
	finishShuttleNewService: (a) =>
		timed(a.time, `shuttle ↔ ${a.otherRef || "—"} → ${a.nextRef || "—"}`),
	changeDescription: (a) => timed(a.time, `"${a.description}"`),
	changeMaxSpeed: (a) => timed(a.time, `max ${a.maxSpeedKmh} km/h`),
};

export function describeAction<K extends Action["kind"]>(
	action: ActionOf<K>,
): string {
	const describe = DESCRIBERS[action.kind];
	return describe ? describe(action) : actionKindLabel(action.kind);
}
