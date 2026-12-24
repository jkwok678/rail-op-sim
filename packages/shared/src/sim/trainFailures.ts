import { endCallingOn } from "./callingOn";
import { nodeOf, type RailGraph } from "./graph";
import { announce } from "./messages";
import { randomBelow } from "./random";
import { placeName, type RunnerContext } from "./timetable";
import { hasPower, isWrecked } from "./trains";
import type { CommandResult, Train } from "./types";

const MAX_HOURS = 9999;

/** why: a name anywhere under the train says more than a cell reference, and the front's is the nearer one. */
export function failurePlace(graph: RailGraph, train: Train): string {
	const nodes = train.segs.map((seg) => nodeOf(graph, seg.node)).reverse();
	const [front] = nodes;
	if (!front) return "the railway";
	return placeName(nodes.find((node) => node.location !== null) ?? front);
}

/** why: RailOS spares a train that is part way on or off the railway, or that the signaller is holding still. */
function canFail(graph: RailGraph, train: Train): boolean {
	if (!hasPower(train) || isWrecked(train)) return false;
	const atRest =
		train.control.mode === "signaller" ? train.speed <= 0 : train.working.done;
	return (
		!atRest &&
		train.segs.every((seg) => nodeOf(graph, seg.node).kind !== "exit")
	);
}

function fail({ graph, state, log }: RunnerContext, train: Train): void {
	train.failed = true;
	endCallingOn(state, train);
	state.counters.trainFailures++;
	const what = `suffered an onboard power failure at ${failurePlace(graph, train)}`;
	announce(
		{ state, log },
		{
			level: "warning",
			text: `${train.headcode} ${what}`,
			message: `${train.headcode} has ${what}`,
		},
	);
}

export function failTrains(ctx: RunnerContext): void {
	const { graph, state, chances } = ctx;
	if (state.trainFailureHours <= 0) return;
	const steps = state.trainFailureHours * chances.trainFailureStepsPerHour;
	for (const train of state.trains) {
		if (canFail(graph, train) && randomBelow(state.random, steps) === 0) {
			fail(ctx, train);
		}
	}
}

export function setTrainFailureRate(
	{ state }: RunnerContext,
	hours: number,
): CommandResult {
	if (state.run !== "prestart") {
		return {
			ok: false,
			message: "Train failures can only be set before the clock starts.",
		};
	}
	if (!Number.isInteger(hours) || hours < 0 || hours > MAX_HOURS) {
		return {
			ok: false,
			message: `The hours must be a whole number from 0 to ${MAX_HOURS}.`,
		};
	}
	state.trainFailureHours = hours;
	return { ok: true };
}
