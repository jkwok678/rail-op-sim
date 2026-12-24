/**
 * why: what has failed is kept apart from the railway itself, whose lies and
 * speeds stay as they are, so a repair has nothing to put back.
 */

import type { SimTime } from "../railway/timetable/time";
import type { Chances } from "./chances";
import type { DisruptionLevel, FailureKind, RepairBand } from "./disruptions";
import {
	type GraphNode,
	type NodeId,
	nodeOf,
	placeName,
	type RailGraph,
} from "./graph";
import type { PerformanceLog } from "./log";
import { announce } from "./messages";
import { randomBelow } from "./random";
import type { Failure, SimState } from "./types";

const SHORTEST_REPAIR_MIN = 10;
const REPAIR_SPREAD_MIN = 170;
export const FAILED_LIMIT_KMH = 10;

/** why: plain track fails by the minute, not each time it is used, so its chance is worked out elsewhere. */
type UsedKind = Exclude<FailureKind, "track">;

interface FailureContext {
	graph: RailGraph;
	state: SimState;
	log: PerformanceLog;
	chances: Chances;
}

const TEXTS: Record<
	FailureKind,
	{ failed: (at: string) => string; restored: (at: string) => string }
> = {
	points: {
		failed: (at) => `Points failed at ${at}`,
		restored: (at) => `Points at ${at} restored to full working order`,
	},
	signal: {
		failed: (at) => `Signal failed at ${at}`,
		restored: (at) => `Signal at ${at} restored to full working order`,
	},
	track: {
		failed: (at) => `Temporary Speed Restriction at ${at}`,
		restored: (at) =>
			`Temporary Speed Restriction at ${at} lifted, track restored to full working order`,
	},
};

/** why: RailOS's "simple" track. Signals fail in their own way, and it leaves out the rest. */
const PLAIN_TRACK: ReadonlySet<GraphNode["kind"]> = new Set([
	"straight",
	"directed",
	"curved",
]);

/** why: the node already says what failed, so the kind is not stored where the two could differ. Null is track that cannot fail. */
export function failureKind(node: GraphNode): FailureKind | null {
	if (node.kind === "switch") return "points";
	if (node.kind === "signal") return "signal";
	return PLAIN_TRACK.has(node.kind) ? "track" : null;
}

function textsFor(node: GraphNode) {
	const kind = failureKind(node);
	if (!kind) throw new Error(`Nothing at ${placeName(node)} can fail.`);
	return TEXTS[kind];
}

const DIAGNOSIS_S = 5 * 60;

/** why: nobody knows how long a repair will take until the fault has been looked at, however short it turns out to be. */
export function repairBand(
	{ failedAt, repairAt }: Failure,
	now: SimTime,
): RepairBand {
	if (now - failedAt <= DIAGNOSIS_S) return "unknown";
	const minutesLeft = (repairAt - now) / 60;
	if (minutesLeft <= 10) return "underTenMinutes";
	if (minutesLeft <= 30) return "underHalfHour";
	if (minutesLeft <= 60) return "underHour";
	if (minutesLeft <= 120) return "underTwoHours";
	return "overTwoHours";
}

export function hasFailed(state: SimState, node: NodeId): boolean {
	return state.failures.some((f) => f.node === node);
}

/** why: a failed signal holds trains by staying red, so the track under it keeps its own speed. */
export function slowsTrains(
	graph: RailGraph,
	state: SimState,
	node: NodeId,
): boolean {
	return (
		hasFailed(state, node) && failureKind(nodeOf(graph, node)) !== "signal"
	);
}

/** why: draws nothing while failures are off, so such a session plays out as it did before there were any. */
export function failsNow(
	{ state, chances }: FailureContext,
	kind: UsedKind,
): boolean {
	const { failureMode, random } = state;
	if (failureMode === "none") return false;
	return randomBelow(random, chances[kind][failureMode]) === 0;
}

/** why: the message box says how it happened, which the log leaves out, so the caller words it. */
export function recordFailure(
	{ graph, state, log }: FailureContext,
	node: NodeId,
	message: string,
): void {
	const minutes =
		randomBelow(state.random, REPAIR_SPREAD_MIN) + SHORTEST_REPAIR_MIN;
	state.failures.push({
		node,
		failedAt: state.time,
		repairAt: state.time + minutes * 60,
	});
	const at = nodeOf(graph, node);
	const text = textsFor(at).failed(placeName(at));
	announce({ state, log }, { level: "warning", text, message });
}

/** why: a signal may fail whenever it changes, by a route or under a train. The message, or null when it still works. */
export function signalFails(ctx: FailureContext, node: NodeId): string | null {
	if (hasFailed(ctx.state, node) || !failsNow(ctx, "signal")) return null;
	const message = `Signal at ${placeName(nodeOf(ctx.graph, node))} failed when changing aspect. Trains can only pass under signaller control.`;
	recordFailure(ctx, node, message);
	return message;
}

/** why: one in a step, as each repair has a message of its own that stops the clock. */
export function repairDue({ graph, state, log }: FailureContext): void {
	const due = state.failures.findIndex((f) => f.repairAt <= state.time);
	const [repaired] = due < 0 ? [] : state.failures.splice(due, 1);
	if (!repaired) return;
	const at = nodeOf(graph, repaired.node);
	const text = textsFor(at).restored(placeName(at));
	announce({ state, log }, { level: "info", text, message: `${text}.` });
}

const MODE_TEXT: Record<DisruptionLevel, string> = {
	none: "No random failures selected",
	minor: "Minor random failures selected",
	moderate: "Moderate random failures selected",
	major: "Major random failures selected",
};

/** why: what has already failed stays failed until its repair, as in RailOS. */
export function setFailureMode(
	{ state, log }: FailureContext,
	mode: DisruptionLevel,
): void {
	if (mode === state.failureMode) return;
	state.failureMode = mode;
	log.info(state.time, MODE_TEXT[mode]);
}
