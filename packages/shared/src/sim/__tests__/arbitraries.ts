import fc from "fast-check";
import type { Map_ } from "../../railway/map/map";
import type { Cell, Timetable } from "../../railway/timetable/types";
import type { Chances } from "../chances";
import { SPEEDS } from "../clock";
import { DISRUPTION_LEVELS } from "../disruptions";
import { createEngine, type Engine, type EngineOptions } from "../engine";
import type { CommandResult, RouteKind, SimCommand } from "../types";
import {
	cell,
	line,
	nameCells,
	service,
	signalledLoop,
	t,
	timetable,
} from "./fixtures";

/**
 * why: random cells on a random railway would make nearly every command a
 * refusal, so the logs are drawn over fixed railways, using their own cells
 * and the train ids their timetables create.
 */
export interface Scenario {
	name: string;
	build: () => { map: Map_; timetable: Timetable };
	cells: Cell[];
	/** why: signals and exits, where a route can start or end, so a set route is not left to chance. */
	routeEnds: Cell[];
	/** why: level crossings, so a click on one is mostly aimed at one. */
	crossings: Cell[];
	trainIds: number[];
	/** why: random commands rarely cancel a route with a train too close to it, so these bring that about from the start: a route set ahead of the first train, then locked. */
	lockPrelude: Step[];
	/** why: random commands almost never move points with failures on, so these break one set. Empty where there are none. */
	failurePrelude: Step[];
}

/** why: the two scenarios' first train comes in at cell 0 and meets its first signal at cell 1. */
const lockPrelude = (to: number): Step[] => [
	{ kind: "command", cmd: { type: "run" } },
	{
		kind: "command",
		cmd: {
			type: "setRoute",
			from: cell(1),
			to: cell(to),
			kind: "preferred",
			via: [],
		},
	},
	{ kind: "advance", seconds: 2 },
	{ kind: "command", cmd: { type: "cancelRoute", at: cell(1), lock: true } },
];

function grid(width: number, height: number): Cell[] {
	const cells: Cell[] = [];
	for (let gy = 0; gy < height; gy++) {
		for (let gx = 0; gx < width; gx++) cells.push(cell(gx, gy));
	}
	return cells;
}

/**
 * X(0) >(1) -(2) P(3) -(4) >(5) -(6) L(7) -(8) <(9) -(10) P(11) <(12) X(13):
 * one train each way, with stations, signals and a crossing between them.
 */
const LINE = "X>-P->-L-<-P<X";

function twoWayLine(): { map: Map_; timetable: Timetable } {
	const map = line(LINE);
	nameCells(map, [3], "Ashfield");
	nameCells(map, [11], "Barton");
	const tt = timetable([
		service(
			"1A01",
			[
				{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
				{
					kind: "stop",
					location: "Ashfield",
					arrive: t("06:01"),
					depart: t("06:02"),
				},
				{
					kind: "stop",
					location: "Barton",
					arrive: t("06:04"),
					depart: t("06:05"),
				},
				{ kind: "finishExit", time: t("06:06"), exits: [cell(13)] },
			],
			{ repeat: { intervalMinutes: 5, headcodeIncrement: 2, count: 2 } },
		),
		service("2B01", [
			{ kind: "startNew", time: t("06:01"), rear: cell(13), front: cell(12) },
			{
				kind: "stop",
				location: "Barton",
				arrive: t("06:02"),
				depart: t("06:03"),
			},
			{
				kind: "stop",
				location: "Ashfield",
				arrive: t("06:05"),
				depart: t("06:06"),
			},
			{ kind: "finishExit", time: t("06:07"), exits: [cell(0)] },
		]),
	]);
	return { map, timetable: tt };
}

/**
 * why: the signalled loop with a timetabled train running right, and a train
 * under signaller control standing at the far end facing it, so the train
 * orders have a train to act on from the first second.
 */
function loop(): { map: Map_; timetable: Timetable } {
	const map = signalledLoop();
	const tt = timetable([
		service("0Z01", [
			{
				kind: "startNew",
				time: t("06:00"),
				rear: cell(8),
				front: cell(7),
				signallerControl: true,
			},
			{ kind: "finishRemainHere" },
		]),
		service("1A01", [
			{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
			{ kind: "finishExit", time: t("06:05"), exits: [cell(8)] },
		]),
	]);
	return { map, timetable: tt };
}

/** why: at RailOS's own chances no short session would ever see a failure. */
const CHANCES: Chances = {
	trainFailureStepsPerHour: 100,
	points: { minor: 4, moderate: 2, major: 1 },
	signal: { minor: 6, moderate: 4, major: 3 },
	trackDays: { minor: 0.02, moderate: 0.01, major: 0 },
};

export const SCENARIOS: Scenario[] = [
	{
		name: "two-way line",
		build: twoWayLine,
		cells: grid(LINE.length, 1),
		routeEnds: [0, 1, 5, 9, 12, 13].map((gx) => cell(gx)),
		crossings: [cell(7)],
		trainIds: [1, 2, 3, 4],
		lockPrelude: lockPrelude(5),
		failurePrelude: [],
	},
	{
		name: "signalled loop",
		build: loop,
		cells: grid(9, 2),
		routeEnds: [cell(0), cell(1), cell(3), cell(4, 1), cell(8)],
		crossings: [],
		trainIds: [1, 2, 3],
		lockPrelude: lockPrelude(3),
		failurePrelude: [
			{ kind: "command", cmd: { type: "setFailureMode", mode: "major" } },
			{ kind: "command", cmd: { type: "togglePoints", at: cell(6) } },
			{ kind: "command", cmd: { type: "acknowledge", id: 1 } },
		],
	},
];

export type Step =
	| { kind: "command"; cmd: SimCommand }
	| { kind: "advance"; seconds: number };

const ROUTE_KINDS: readonly RouteKind[] = ["auto", "preferred", "unrestricted"];

function commandArb(scenario: Scenario): fc.Arbitrary<SimCommand> {
	const at = fc.constantFrom(...scenario.cells);
	const end = fc.oneof(
		{ weight: 4, arbitrary: fc.constantFrom(...scenario.routeEnds) },
		{ weight: 1, arbitrary: at },
	);
	const kind = fc.constantFrom(...ROUTE_KINDS);
	// why: a random via point almost always rules the route out, so most routes go without one.
	const via = fc.oneof(
		{ weight: 4, arbitrary: fc.constant<Cell[]>([]) },
		{ weight: 1, arbitrary: fc.array(at, { minLength: 1, maxLength: 2 }) },
	);
	const trainId = fc.constantFrom(...scenario.trainIds);
	const onTrain = (
		type:
			| "takeControl"
			| "restoreTimetable"
			| "moveForwards"
			| "stop"
			| "changeDirection"
			| "stepForward"
			| "passRed"
			| "removeTrain"
			| "signallerJoin"
			| "becomeNewService"
			| "repairTrain",
	) => trainId.map((id): SimCommand => ({ type, trainId: id }));
	// why: weighted towards routes and train orders, the commands that move a session on; a pause or a removal mostly ends one.
	return fc.oneof(
		{ weight: 2, arbitrary: fc.constant<SimCommand>({ type: "run" }) },
		{ weight: 1, arbitrary: fc.constant<SimCommand>({ type: "pause" }) },
		{
			weight: 1,
			arbitrary: fc
				.constantFrom(...SPEEDS, 3)
				.map((speed): SimCommand => ({ type: "setSpeed", speed })),
		},
		{
			weight: 1,
			arbitrary: fc
				.constantFrom(1, 10, 60)
				.map((minutes): SimCommand => ({ type: "jumpClock", minutes })),
		},
		{
			weight: 2,
			arbitrary: fc
				.constantFrom(...DISRUPTION_LEVELS)
				.map((mode): SimCommand => ({ type: "setFailureMode", mode })),
		},
		// why: a message holds the clock and refuses all else, so without these a session ends at the first.
		{
			weight: 8,
			arbitrary: fc
				.integer({ min: 1, max: 5 })
				.map((id): SimCommand => ({ type: "acknowledge", id })),
		},
		{
			weight: 2,
			arbitrary: fc
				.record({ at: end, kind })
				.map((c): SimCommand => ({ type: "checkRouteStart", ...c })),
		},
		{
			weight: 8,
			arbitrary: fc
				.record({ from: end, to: end, kind, via })
				.map((c): SimCommand => ({ type: "setRoute", ...c })),
		},
		{
			weight: 2,
			arbitrary: fc.constant<SimCommand>({ type: "setAllAutoRoutes" }),
		},
		{
			weight: 1,
			arbitrary: end.map((c): SimCommand => ({ type: "callOn", at: c })),
		},
		{
			weight: 2,
			// why: any cell, mostly, since a cut along a route is the case that needs finding, and route ends are only its start.
			arbitrary: fc
				.record({
					at: fc.oneof(
						{ weight: 3, arbitrary: at },
						{ weight: 1, arbitrary: end },
					),
					lock: fc.boolean(),
				})
				.map((c): SimCommand => ({ type: "cancelRoute", ...c })),
		},
		{
			weight: 2,
			arbitrary: at.map((c): SimCommand => ({ type: "togglePoints", at: c })),
		},
		{
			weight: 2,
			arbitrary: (scenario.crossings.length > 0
				? fc.constantFrom(...scenario.crossings)
				: at
			).map((c): SimCommand => ({ type: "toggleCrossing", at: c })),
		},
		{
			weight: 4,
			arbitrary: fc.oneof(
				onTrain("takeControl"),
				onTrain("restoreTimetable"),
				onTrain("moveForwards"),
				onTrain("stop"),
				onTrain("changeDirection"),
				onTrain("stepForward"),
				onTrain("passRed"),
				onTrain("signallerJoin"),
				onTrain("becomeNewService"),
				onTrain("repairTrain"),
			),
		},
		{ weight: 1, arbitrary: onTrain("removeTrain") },
		{
			weight: 2,
			arbitrary: fc
				.constantFrom(...DISRUPTION_LEVELS)
				.map((mode): SimCommand => ({ type: "setDelayMode", mode })),
		},
		{
			weight: 1,
			arbitrary: fc
				.record({ trainId, toIndex: fc.integer({ min: 0, max: 5 }) })
				.map((c): SimCommand => ({ type: "skipActions", ...c })),
		},
		{
			weight: 1,
			arbitrary: fc
				.record({ trainId, reminder: fc.option(fc.string({ maxLength: 8 })) })
				.map((c): SimCommand => ({ type: "setReminder", ...c })),
		},
		{
			weight: 1,
			arbitrary: fc
				.constantFrom(0, 1, 9999, -1)
				.map((hours): SimCommand => ({ type: "setTrainFailureRate", hours })),
		},
	);
}

/** why: whole multiples of half a step, so a split test does not cross a float boundary on `SIM_DT - 1e-9`. */
export const HALF_STEP = 0.05;
export const advanceSeconds = fc
	.integer({ min: 0, max: 1800 })
	.map((n) => n * HALF_STEP);

/** why: matches the host's ~16ms frame deltas times clock speed, so replay and resume also cover unaligned float carries. */
export const frameAdvanceSeconds = fc.oneof(
	advanceSeconds,
	fc
		.double({ min: 0, max: 5, noNaN: true, noDefaultInfinity: true })
		.filter((n) => !Object.is(n, -0)),
);

function stepArb(
	scenario: Scenario,
	secondsArb: fc.Arbitrary<number>,
): fc.Arbitrary<Step> {
	return fc.oneof(
		{
			weight: 3,
			arbitrary: commandArb(scenario).map(
				(cmd): Step => ({ kind: "command", cmd }),
			),
		},
		{
			weight: 2,
			arbitrary: secondsArb.map(
				(seconds): Step => ({ kind: "advance", seconds }),
			),
		},
	);
}

const command = (cmd: SimCommand): Step => ({ kind: "command", cmd });

/** why: most logs start the clock, or the session never leaves prestart and the trains never appear. */
export function commandLogArb(
	scenario: Scenario,
	secondsArb: fc.Arbitrary<number> = advanceSeconds,
): fc.Arbitrary<Step[]> {
	return fc
		.tuple(
			fc.oneof({ weight: 9, arbitrary: fc.constant(true) }, fc.constant(false)),
			fc.oneof({ weight: 3, arbitrary: fc.constant(false) }, fc.constant(true)),
			fc.oneof({ weight: 3, arbitrary: fc.constant(false) }, fc.constant(true)),
			fc.array(stepArb(scenario, secondsArb), { maxLength: 30 }),
			// why: it can only be set before the clock starts, which is nearly always the first step.
			fc.oneof({ weight: 2, arbitrary: fc.constant(0) }, fc.constant(1)),
		)
		.map(([start, locked, failing, steps, hours]) => {
			const opening: Step[] = [
				...(hours > 0 ? [command({ type: "setTrainFailureRate", hours })] : []),
				...(failing ? scenario.failurePrelude : []),
			];
			if (locked) return [...opening, ...scenario.lockPrelude, ...steps];
			const run = command({ type: "run" });
			return start ? [...opening, run, ...steps] : [...opening, ...steps];
		});
}

export function newEngine(
	scenario: Scenario,
	snapshot?: EngineOptions["snapshot"],
): Engine {
	return createEngine({ ...scenario.build(), snapshot, chances: CHANCES });
}

/** why: returns each command's result, so two runs can be compared on what the signaller was told as well as on the state. */
export function play(engine: Engine, steps: readonly Step[]): CommandResult[] {
	const results: CommandResult[] = [];
	for (const step of steps) {
		if (step.kind === "command") results.push(engine.handle(step.cmd));
		else engine.advance(step.seconds);
	}
	return results;
}
