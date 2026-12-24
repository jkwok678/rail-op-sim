import { failureKind, hasFailed, recordFailure } from "./failures";
import { type NodeId, nodeOf, placeName, type RailGraph } from "./graph";
import { randomBelow } from "./random";
import type { RunnerContext } from "./timetable";

const DAY_MIN = 1440;

export function plainTrackOf(graph: RailGraph): NodeId[] {
	return graph.nodes
		.filter((node) => failureKind(node) === "track")
		.map((node) => node.id);
}

const minuteOf = (time: number): number => Math.floor(time / 60);

/**
 * why: goes by the minute on the clock, not by 60 seconds since the last check,
 * so checks do not drift, and a jump of the clock gives one check, as in RailOS.
 */
export function restrictTrack(ctx: RunnerContext): void {
	const { graph, state, chances, plainTrack } = ctx;
	const { failureMode, random } = state;
	if (failureMode === "none" || plainTrack.length === 0) return;
	if (minuteOf(state.time) <= minuteOf(state.trackCheckedAt)) return;
	state.trackCheckedAt = state.time;
	const days = chances.trackDays[failureMode];
	// why: at least 2, as in RailOS, or a huge railway would have one every minute.
	const oneIn = Math.max(2, Math.floor((days * DAY_MIN) / plainTrack.length));
	if (randomBelow(random, oneIn) !== 0) return;
	const node = plainTrack[randomBelow(random, plainTrack.length)];
	if (node === undefined || hasFailed(state, node)) return;
	const at = placeName(nodeOf(graph, node));
	recordFailure(
		ctx,
		node,
		`Temporary Speed Restriction imposed at ${at}. Speed limit of 10km/hour applies until track repaired.`,
	);
}
