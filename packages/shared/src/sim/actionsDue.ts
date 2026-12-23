/**
 * why: RailOS's Actions Due list, `CalcTimeToAct` and `UpdateActionsDuePanel`.
 * It looks as far as the next red signal, beyond any braking distance, so it
 * cannot use the look-ahead the trains drive by. It is worked out from the
 * state when a view is sent, and never stored.
 */

import type { SimTime } from "../railway/timetable/time";
import { occKeyOf, type Seg, segLength } from "./graph";
import { nextSeg, sameSeg, trainKeys } from "./occupancy";
import {
	actionsOf,
	arriveAt,
	type Entrant,
	expectedDeparture,
	nextStop,
	type RunnerContext,
	repeatHeadcode,
	trainForRun,
} from "./timetable";
import {
	effectiveMaxSpeed,
	hasPower,
	isRedAgainst,
	isWrecked,
	locationOf,
	startPosition,
} from "./trains";
import type { ActionDueView, SimState, Train, TrainWorking } from "./types";

const MAX_ACTIONS = 20;
const HORIZON_S = 60 * 60;
/** why: RailOS calls anything under a quarter of a minute "NOW". */
const NOW_S = 15;
/** why: the speed RailOS assumes for a train that is standing or crawling. */
const MIN_SPEED_MS = 30 / 3.6;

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

/** why: null when the train needs nothing from the signaller. */
function secondsToAct(outlook: Outlook, train: Train): number | null {
	const { time } = outlook.ctx.state;
	if (isWrecked(train) || train.status === "spad") return 0;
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
	if (train.segs.some((seg) => isHeld(outlook, train, seg))) return null;
	const red = timeAtRed(outlook, train, from);
	return red === null ? null : red - state.time;
}

function isHeld({ ctx, held }: Outlook, train: Train, seg: Seg): boolean {
	const holder = held.get(occKeyOf(ctx.graph, seg));
	return holder !== undefined && holder !== train.id;
}

/** why: a signal in an automatic route clears by itself, as the train or crossing ahead of it does. */
const clearsItself = (state: SimState, signal: Seg): boolean =>
	state.routes.some(
		({ kind, segs }) =>
			kind === "auto" && segs.some((seg) => sameSeg(seg, signal)),
	);

/**
 * why: null when no red signal is the next thing to stop the train for good. It
 * leaves the railway, runs out of track, comes up behind another train, or has
 * more to do at a stop first. Its working is worked through on the way, so
 * this must be given a copy.
 */
function timeAtRed(
	outlook: Outlook,
	train: Train,
	from: SimTime,
): SimTime | null {
	const { ctx } = outlook;
	const { graph, state } = ctx;
	const signals = {
		graph,
		state,
		allowedRedSignalNode:
			train.control.mode === "signaller"
				? train.control.allowedRedSignalNode
				: null,
	};
	const speed = Math.min(
		Math.max(train.speed, MIN_SPEED_MS),
		effectiveMaxSpeed(train),
	);
	let seg = train.segs.at(-1);
	let time = from - train.frontM / speed;
	// why: a train can circle a loop with no red signal in it for ever.
	for (let i = 0; seg && i < graph.nodes.length * 2; i++) {
		time += segLength(graph, seg) / speed;
		const next = nextSeg(graph, state.lies, seg);
		const leaves = timeAfterStop(ctx, train, seg, next, time);
		if (leaves === null || !next) return null;
		time = leaves;
		if (isRedAgainst(signals, next)) {
			return clearsItself(state, next) ? null : time;
		}
		if (isHeld(outlook, train, next)) return null;
		seg = next;
	}
	return null;
}

/** why: the same time when the train does not call here, and null when it has more to do here than leave. */
function timeAfterStop(
	ctx: RunnerContext,
	{ control, working }: Train,
	seg: Seg,
	next: Seg | null,
	time: SimTime,
): SimTime | null {
	if (control.mode === "signaller") return time;
	const here = locationOf(ctx.graph, seg);
	if (here === null || here === locationOf(ctx.graph, next)) return time;
	const due = nextStop(actionsOf(ctx, working), working.index);
	if (due?.stop.location !== here) return time;
	working.index = due.index;
	working.extraDwell = 0;
	arriveAt(working, due.stop, time);
	return leave(ctx, working);
}

function leave(ctx: RunnerContext, working: TrainWorking): SimTime | null {
	const departure = expectedDeparture(ctx, working);
	if (!departure) return null;
	working.index = departure.index;
	return departure.time;
}
