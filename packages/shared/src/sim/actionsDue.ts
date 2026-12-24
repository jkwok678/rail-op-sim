/**
 * why: RailOS's Actions Due list, `CalcTimeToAct` and `UpdateActionsDuePanel`.
 * It looks as far as the next red signal, beyond any braking distance, so it
 * cannot use the look-ahead the trains drive by. It is worked out from the
 * state when a view is sent, and never stored.
 */

import { repeatHeadcode } from "../railway/timetable/repeats";
import type { SimTime } from "../railway/timetable/time";
import type { ActionOf } from "../railway/timetable/types";
import { wholeMinutes } from "./delays";
import { hasFailed } from "./failures";
import { occKeyOf, type Seg, segLength } from "./graph";
import { nextSeg, sameSeg, trainKeys } from "./occupancy";
import {
	actionsOf,
	arriveAt,
	type Entrant,
	expectedDeparture,
	nextStop,
	type RunnerContext,
	startingUnderSignaller,
	trainForRun,
} from "./timetable";
import {
	effectiveMaxSpeed,
	hasPower,
	isRedAgainst,
	isWrecked,
	locationOf,
	speedLimit,
	startPosition,
} from "./trains";
import type { ActionDueView, SimState, Train, TrainWorking } from "./types";

const MAX_ACTIONS = 20;
const HORIZON_S = 60 * 60;
/** why: RailOS calls anything under a quarter of a minute "NOW". */
const NOW_S = 15;
const MIN_SPEED_KMH = 30;

/** why: an id no train has, for one that has yet to enter. */
const NOT_ENTERED = -1;

interface Outlook {
	ctx: RunnerContext;
	/** why: the track every train holds, gathered once for the whole list. */
	held: ReadonlyMap<number, number>;
}

export function actionsDue(
	ctx: RunnerContext,
	entrants: readonly Entrant[],
): ActionDueView[] {
	const outlook = { ctx, held: trainKeys(ctx.graph, ctx.state.trains) };
	return [
		...ctx.state.trains.map((train) => ({
			seconds: secondsToAct(outlook, train),
			headcode: train.headcode,
			where: { trainId: train.id },
			...(wholeMinutes(train.delayS) > 0 && { delayed: true as const }),
		})),
		...entrants.map((entrant) => ({
			seconds: secondsToEnterAndAct(outlook, entrant),
			headcode: repeatHeadcode(entrant.service, entrant.run.repeat),
			where: { gx: entrant.start.rear.gx, gy: entrant.start.rear.gy },
		})),
	]
		.flatMap(({ seconds, ...action }) =>
			seconds !== null && seconds < HORIZON_S ? [{ ...action, seconds }] : [],
		)
		.sort((a, b) => a.seconds - b.seconds)
		.slice(0, MAX_ACTIONS)
		.map(({ seconds, ...action }) => ({
			...action,
			due: seconds < NOW_S ? "now" : Math.floor(seconds / 60),
		}));
}

/** why: already dealt with, or beyond the signaller's help. */
function needsNothing(train: Train): boolean {
	const { control, working } = train;
	const calledOn = train.callingOn || train.allowedCallOnNode !== null;
	const settled =
		control.mode === "signaller" ? control.order.kind === "stop" : working.done;
	return calledOn || settled || (train.speed === 0 && !hasPower(train));
}

/** why: one already under signaller control has had the attention it needs. */
const awaitsRepair = (train: Train): boolean =>
	train.failed && train.speed <= 0 && train.control.mode === "timetable";

/** why: null when the train needs nothing from the signaller. */
function secondsToAct(outlook: Outlook, train: Train): number | null {
	const { time } = outlook.ctx.state;
	if (isWrecked(train) || train.status === "spad") return 0;
	if (awaitsRepair(train)) return 0;
	if (needsNothing(train)) return null;
	const probe = { ...train, working: { ...train.working } };
	let from = time;
	if (train.status === "dwelling") {
		const leaves = leave(outlook.ctx, probe.working);
		if (leaves === null || train.wait === "train") return null;
		from = Math.max(time, leaves);
	} else if (train.wait === "train" || train.wait === "buffers") {
		return 0;
	}
	const red = timeAtRed(outlook, probe, from);
	return red === null ? null : red - time;
}

function secondsToEnterAndAct(
	outlook: Outlook,
	{ run, service, start, due }: Entrant,
): number | null {
	const { graph, state } = outlook.ctx;
	const from = Math.max(due, state.time);
	const position = startPosition(graph, state.lies, start.rear, start.front);
	if (!position || !service.train) return null;
	const train = trainForRun(NOT_ENTERED, run, service, service.train, from);
	train.segs = position.segs;
	train.frontM = position.frontM;
	if (start.kind === "startNew" && start.signallerControl) {
		train.control = startingUnderSignaller("move");
	}
	if (train.segs.some((seg) => isHeld(outlook, train, seg))) return null;
	const red = timeAtRed(outlook, train, from);
	return red === null ? null : red - state.time;
}

function isHeld({ ctx, held }: Outlook, train: Train, seg: Seg): boolean {
	const holder = held.get(occKeyOf(ctx.graph, seg));
	return holder !== undefined && holder !== train.id;
}

/** why: a signal in an automatic route clears by itself, as the train or crossing ahead of it does. One that has failed does not. */
const clearsItself = (state: SimState, signal: Seg): boolean =>
	!hasFailed(state, signal.node) &&
	state.routes.some(
		({ kind, segs }) =>
			kind === "auto" && segs.some((seg) => sameSeg(seg, signal)),
	);

interface Call {
	stop: ActionOf<"stop">;
	index: number;
	distanceM: number;
}

interface RunToRed {
	distanceM: number;
	/** why: a plain mean over the cells, whatever their lengths, as RailOS takes it. */
	meanLimitMs: number;
	calls: Call[];
}

/** why: "other" is anything that ends the run without the signaller being needed. Null when the way is clear. */
function whatStopsAt(
	outlook: Outlook,
	train: Train,
	next: Seg | null,
): "red" | "other" | null {
	if (!next) return "other";
	const { graph, state } = outlook.ctx;
	const { control } = train;
	const allowedRedSignalNode =
		control.mode === "signaller" ? control.allowedRedSignalNode : null;
	if (isRedAgainst({ graph, state, allowedRedSignalNode }, next)) {
		return clearsItself(state, next) ? "other" : "red";
	}
	return isHeld(outlook, train, next) ? "other" : null;
}

/**
 * why: null when no red signal is the next thing to stop the train for good. It
 * leaves the railway, runs out of track, comes up behind another train, or has
 * more to do at a stop first.
 */
function runToRed(outlook: Outlook, train: Train): RunToRed | null {
	const { ctx } = outlook;
	const { graph, state } = ctx;
	const working = { ...train.working };
	const calls: Call[] = [];
	let seg = train.segs.at(-1) ?? null;
	let distanceM = -train.frontM;
	let limits = 0;
	// why: a train can circle a loop with no red signal in it for ever.
	for (let cells = 1; seg && cells <= graph.nodes.length * 2; cells++) {
		distanceM += segLength(graph, seg);
		limits += speedLimit(graph, state, seg);
		const next = nextSeg(graph, state.lies, seg);
		const due = callDue(ctx, { control: train.control, working }, seg, next);
		if (due) {
			calls.push({ ...due, distanceM });
			// why: when it leaves does not matter yet, only whether it does.
			if (leaveAfter(ctx, working, due, 0) === null) return null;
		}
		const ahead = whatStopsAt(outlook, train, next);
		if (ahead === "other") return null;
		if (ahead === "red") {
			return { distanceM, meanLimitMs: limits / cells, calls };
		}
		seg = next;
	}
	return null;
}

/** why: RailOS's own estimates, found by experiment, so a train just setting off is not taken to crawl all the way. */
function averageSpeed(
	train: Train,
	{ distanceM, meanLimitMs, calls }: RunToRed,
): number {
	const topSpeed = effectiveMaxSpeed(train);
	if (train.control.mode === "signaller") return topSpeed;
	const km = distanceM / 1000;
	const kmh =
		calls.length > 0
			? 44 + 8.75 * (km / calls.length)
			: 60 + 44 * Math.sqrt(Math.max(0, km));
	const allowed = Math.min(kmh / 3.6, meanLimitMs);
	return Math.min(Math.max(allowed, MIN_SPEED_KMH / 3.6), topSpeed);
}

/** why: the train's working is worked through on the way, so this must be given a copy. */
function timeAtRed(
	outlook: Outlook,
	train: Train,
	from: SimTime,
): SimTime | null {
	const run = runToRed(outlook, train);
	if (!run) return null;
	const speed = averageSpeed(train, run);
	let time = from;
	let distanceM = 0;
	for (const call of run.calls) {
		time += (call.distanceM - distanceM) / speed;
		distanceM = call.distanceM;
		const leaves = leaveAfter(outlook.ctx, train.working, call, time);
		if (leaves === null) return null;
		time = leaves;
	}
	return time + (run.distanceM - distanceM) / speed;
}

/** why: null when the train does not call where this track ends. */
function callDue(
	ctx: RunnerContext,
	{ control, working }: Pick<Train, "control" | "working">,
	seg: Seg,
	next: Seg | null,
): ReturnType<typeof nextStop> {
	if (control.mode === "signaller") return null;
	const here = locationOf(ctx.graph, seg);
	if (here === null || here === locationOf(ctx.graph, next)) return null;
	const due = nextStop(actionsOf(ctx, working), working.index);
	return due?.stop.location === here ? due : null;
}

/** why: null when it has more to do there than leave. */
function leaveAfter(
	ctx: RunnerContext,
	working: TrainWorking,
	{ stop, index }: Pick<Call, "stop" | "index">,
	time: SimTime,
): SimTime | null {
	working.index = index;
	working.extraDwell = 0;
	arriveAt(working, stop, time);
	return leave(ctx, working);
}

function leave(ctx: RunnerContext, working: TrainWorking): SimTime | null {
	const departure = expectedDeparture(ctx, working);
	if (!departure) return null;
	working.index = departure.index;
	return departure.time;
}
