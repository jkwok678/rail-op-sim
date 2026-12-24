/**
 * why: what has failed is kept apart from the railway itself, whose lies and
 * speeds stay as they are, so a repair has nothing to put back.
 */

import type { Chances } from "./chances";
import type { DisruptionLevel } from "./disruptions";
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
import type { SimState } from "./types";

const SHORTEST_REPAIR_MIN = 10;
const REPAIR_SPREAD_MIN = 170;
export const FAILED_LIMIT_KMH = 10;

type FailureKind = "points";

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
};

/** why: the node already says what failed, so the kind is not stored where the two could differ. Null is track that cannot fail. */
export function failureKind(node: GraphNode): FailureKind | null {
	return node.kind === "switch" ? "points" : null;
}

function textsFor(node: GraphNode) {
	const kind = failureKind(node);
	if (!kind) throw new Error(`Nothing at ${placeName(node)} can fail.`);
	return TEXTS[kind];
}

export function hasFailed(state: SimState, node: NodeId): boolean {
	return state.failures.some((f) => f.node === node);
}

/** why: draws nothing while failures are off, so such a session plays out as it did before there were any. */
export function failsNow(
	{ state, chances }: FailureContext,
	kind: FailureKind,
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
