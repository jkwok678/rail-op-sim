import { repeatHeadcode } from "../railway/timetable/repeats";
import type { Action } from "../railway/timetable/types";
import { endCallingOn } from "./callingOn";
import {
	isFacingSignal,
	leavesMap,
	nodeOf,
	occKeyOf,
	placeName,
	type RailGraph,
	type Seg,
	segLength,
} from "./graph";
import { holderOf, nextSeg, sameSeg, trainKeys } from "./occupancy";
import {
	actionsOf,
	becomeService,
	handoverTarget,
	hasArrived,
	isCommand,
	mergeTrainInto,
	onStopped,
	type RunnerContext,
	reverse,
	segLengthOf,
	trainTimetableRows,
} from "./timetable";
import { emitIncident } from "./trainEvents";
import { failurePlace } from "./trainFailures";
import { hasPower, isWrecked } from "./trains";
import type {
	CommandResult,
	SimCommand,
	Train,
	TrainWorking,
	WaitReason,
} from "./types";

const ok = (message?: string): CommandResult =>
	message ? { ok: true, message } : { ok: true };
const fail = (message: string): CommandResult => ({ ok: false, message });
const NO_POWER = "The train has no power.";

/** why: null when the train still runs. */
function wreckRefusal(train: Train, cannot: string): string | null {
	if (!isWrecked(train)) return null;
	const kind = train.status === "derailed" ? "Derailed" : "Crashed";
	return `${kind} trains cannot ${cannot}.`;
}

/** why: a signal, a train, buffers or no power still blocks a train the signaller is driving. A station wait does not. */
const OBSTRUCTION_WAIT = new Set<WaitReason>([
	"signal",
	"train",
	"buffers",
	"power",
]);

function isFinishAction(a: Action): boolean {
	return (
		a.kind === "finishNewService" ||
		a.kind === "finishJoin" ||
		a.kind === "finishToShuttle" ||
		a.kind === "finishRemainHere" ||
		a.kind === "finishExit" ||
		a.kind === "finishShuttleRemainHere" ||
		a.kind === "finishShuttleNewService"
	);
}

/**
 * why: RailOS counts a skipped event unless it is a pass, a departure, a
 * finish, or a change of direction, description or top speed.
 */
function isSignificant(a: Action): boolean {
	if (isFinishAction(a)) return false;
	switch (a.kind) {
		case "pass":
		case "changeDirection":
		case "changeDescription":
		case "changeMaxSpeed":
			return false;
		case "stop":
			return a.arrive !== undefined;
		default:
			return true;
	}
}

const countSignificant = (actions: readonly Action[]): number =>
	actions.filter(isSignificant).length;

function findTrain(ctx: RunnerContext, trainId: number): Train | null {
	return ctx.state.trains.find((t) => t.id === trainId) ?? null;
}

function frontLocation(graph: RailGraph, train: Train): string | null {
	const front = train.segs.at(-1);
	return front ? nodeOf(graph, front.node).location : null;
}

function markRunDone(ctx: RunnerContext, trainId: number): void {
	const run = ctx.state.runs.find((r) => r.trainId === trainId);
	if (run) run.status = "done";
}

export function canRestoreTimetable(
	graph: RailGraph,
	train: Train,
): { ok: true } | { ok: false; reason: string } {
	const wrecked = wreckRefusal(train, "be controlled");
	if (wrecked) return { ok: false, reason: wrecked };
	if (train.control.mode !== "signaller") {
		return { ok: false, reason: "Train is already under timetable control." };
	}
	if (train.speed > 0) {
		return {
			ok: false,
			reason: "Train must be stopped before restoring timetable control.",
		};
	}
	if (train.working.done) {
		return { ok: false, reason: "Train has finished its timetable." };
	}
	if (
		train.control.restoreLocation !== null &&
		frontLocation(graph, train) !== train.control.restoreLocation
	) {
		return {
			ok: false,
			reason: `Return train to ${train.control.restoreLocation} before restoring timetable control.`,
		};
	}
	return { ok: true };
}

export interface FollowOnCandidate {
	/** why: the headcode the repeat will actually carry, after the increment. */
	nextRef: string;
	/** why: the ref in the timetable, before the repeat increment is applied. */
	rawRef: string;
	repeat: number;
	/** why: where in the current service the hand-over is booked. */
	finishIndex: number;
	/** why: where the follow-on first calls or passes at the train's stop. */
	matchIndex: number;
	/** why: the action in the follow-on the train resumes at, skipping the start it is already past. */
	resumeIndex: number;
}

/**
 * why: null unless the train is standing at the stop where the follow-on is
 * booked, so it can become that service early.
 */
export function availableFollowOnService(
	ctx: RunnerContext,
	train: Train,
): FollowOnCandidate | null {
	if (
		isWrecked(train) ||
		train.control.mode !== "timetable" ||
		train.working.done ||
		train.speed > 0 ||
		train.working.at === null
	) {
		return null;
	}
	const target = handoverTarget(ctx, train);
	if (!target) return null;
	const next = ctx.services.get(target.ref);
	if (!next) return null;

	const here = train.working.at;
	const matchIdx = next.actions.findIndex(
		(a, i) =>
			i >= 1 && (a.kind === "stop" || a.kind === "pass") && a.location === here,
	);
	const matched = next.actions[matchIdx];
	if (!matched) return null;
	const resumeIndex =
		matched.kind === "pass" ||
		(matched.kind === "stop" && matched.depart === undefined)
			? matchIdx + 1
			: matchIdx;

	return {
		nextRef: repeatHeadcode(next, target.repeat),
		rawRef: next.ref,
		finishIndex: target.actionIndex,
		matchIndex: matchIdx,
		resumeIndex,
		repeat: target.repeat,
	};
}

/** why: null when `cmd` is not a train command, so the engine can try the route commands. */
export function handleTrainCommand(
	ctx: RunnerContext,
	cmd: SimCommand,
): CommandResult | null {
	switch (cmd.type) {
		case "takeControl":
			return takeControl(ctx, cmd.trainId);
		case "restoreTimetable":
			return restoreTimetable(ctx, cmd.trainId);
		case "moveForwards":
			return moveForwards(ctx, cmd.trainId);
		case "stop":
			return stopTrain(ctx, cmd.trainId);
		case "changeDirection":
			return changeDirection(ctx, cmd.trainId);
		case "stepForward":
			return stepForward(ctx, cmd.trainId);
		case "passRed":
			return passRed(ctx, cmd.trainId);
		case "removeTrain":
			return removeTrain(ctx, cmd.trainId);
		case "signallerJoin":
			return signallerJoin(ctx, cmd.trainId);
		case "skipActions":
			return skipActions(ctx, cmd.trainId, cmd.toIndex);
		case "becomeNewService":
			return becomeNewService(ctx, cmd.trainId);
		case "setReminder":
			return setReminder(ctx, cmd.trainId, cmd.reminder);
		case "setActionReminder":
			return setActionReminder(ctx, cmd.trainId, cmd.index, cmd.departure);
		case "repairTrain":
			return repairTrain(ctx, cmd.trainId);
		default:
			return null;
	}
}

function requireControllableTrain(
	ctx: RunnerContext,
	trainId: number,
	cannot = "be controlled",
): Train | CommandResult {
	const train = findTrain(ctx, trainId);
	if (!train) return fail("Train not found.");
	const wrecked = wreckRefusal(train, cannot);
	return wrecked ? fail(wrecked) : train;
}

function takeControl(ctx: RunnerContext, trainId: number): CommandResult {
	const train = requireControllableTrain(ctx, trainId);
	if ("ok" in train) return train;
	if (train.control.mode === "signaller")
		return fail("Train is already under signaller control.");

	endCallingOn(ctx.state, train);
	const restoreLocation =
		train.speed <= 0 && train.working.at !== null ? train.working.at : null;

	if (train.speed > 0) {
		train.control = {
			mode: "signaller",
			order: { kind: "move" },
			restoreLocation: null,
			allowedRedSignalNode: null,
		};
		train.status = "running";
		train.wait = null;
	} else {
		train.control = {
			mode: "signaller",
			order: { kind: "stop" },
			restoreLocation,
			allowedRedSignalNode: null,
		};
		train.speed = 0;
		const keepWait =
			train.status === "waiting" && OBSTRUCTION_WAIT.has(train.wait);
		train.status = "waiting";
		if (!keepWait) train.wait = "signaller";
	}
	ctx.log.info(
		ctx.state.time,
		`${train.headcode} placed under signaller control`,
	);
	return ok();
}

function restoreTimetable(ctx: RunnerContext, trainId: number): CommandResult {
	const train = findTrain(ctx, trainId);
	if (!train) return fail("Train not found.");
	const check = canRestoreTimetable(ctx.graph, train);
	if (!check.ok) return fail(check.reason);

	const restoreLocation =
		train.control.mode === "signaller" ? train.control.restoreLocation : null;
	train.control = { mode: "timetable" };
	ctx.log.info(
		ctx.state.time,
		`${train.headcode} restored to timetable control`,
	);

	const here = frontLocation(ctx.graph, train);
	if (restoreLocation !== null && here === restoreLocation) {
		train.working.at = restoreLocation;
		train.working.arrivedAt ??= ctx.state.time;
	} else if (train.working.at && train.working.at !== here) {
		train.working.at = null;
		train.working.arrivedAt = null;
		train.working.releaseAt = null;
	}

	if (train.working.at && train.working.at === here) {
		train.status = "dwelling";
		train.wait = null;
	} else {
		const { wait } = train;
		train.status = "waiting";
		// why: a train already standing sends no "stopped", so one driven into its platform by hand would never arrive.
		train.wait = null;
		onStopped(ctx, train, wait);
	}
	return ok();
}

function moveForwards(ctx: RunnerContext, trainId: number): CommandResult {
	const train = requireControllableTrain(ctx, trainId, "be moved");
	if ("ok" in train) return train;
	if (train.control.mode !== "signaller")
		return fail("Take signaller control before ordering movement.");
	if (train.speed <= 0 && !hasPower(train)) return fail(NO_POWER);

	train.control.order = { kind: "move" };
	if (train.speed <= 0) {
		train.status = "waiting";
		if (train.wait === "signaller") train.wait = null;
	}
	ctx.log.info(ctx.state.time, `${train.headcode} ordered to move forwards`);
	return ok();
}

function stopTrain(ctx: RunnerContext, trainId: number): CommandResult {
	const train = requireControllableTrain(ctx, trainId);
	if ("ok" in train) return train;
	if (train.control.mode !== "signaller")
		return fail("Take signaller control before stopping the train.");

	train.control.order = { kind: "stop" };
	if (train.speed <= 0) {
		train.speed = 0;
		train.status = "waiting";
		if (train.wait === null || train.wait === "station") {
			train.wait = "signaller";
		}
	}
	ctx.log.info(ctx.state.time, `${train.headcode} ordered to stop`);
	return ok();
}

function changeDirection(ctx: RunnerContext, trainId: number): CommandResult {
	const train = requireControllableTrain(ctx, trainId, "change direction");
	if ("ok" in train) return train;
	if (train.control.mode !== "signaller")
		return fail("Take signaller control before changing direction.");
	if (train.speed > 0)
		return fail("Train must be stopped before changing direction.");
	if (train.segs.length === 0) return fail("Train is not on the railway.");
	if (train.segs.length === 1 && train.frontM <= 0) {
		return fail("Train has not entered the railway yet.");
	}

	reverse(ctx, train);
	train.control.allowedRedSignalNode = null;
	train.control.order = { kind: "stop" };
	train.status = "waiting";
	train.wait = "signaller";

	const here = frontLocation(ctx.graph, train);
	if (train.working.at && train.working.at !== here) {
		train.working.at = null;
		train.working.arrivedAt = null;
		train.working.releaseAt = null;
	}

	ctx.log.info(ctx.state.time, `${train.headcode} changed direction`);
	return ok();
}

function stepDistanceAhead(
	ctx: RunnerContext,
	train: Train,
	front: Seg,
	frontLen: number,
	rem: number,
): number | string {
	const { graph, state } = ctx;
	const next = nextSeg(graph, state.lies, front);
	if (!next) {
		return leavesMap(graph, front) ? frontLen : "Train is at buffer stops.";
	}
	const allowedRed =
		train.control.mode === "signaller"
			? train.control.allowedRedSignalNode
			: null;
	if (
		isFacingSignal(graph, next) &&
		state.aspects[next.node] === 0 &&
		next.node !== allowedRed
	) {
		return "Cannot step forward past a red signal.";
	}
	const others = trainKeys(
		graph,
		state.trains.filter((t) => t !== train),
	);
	if (holderOf(graph, others, next) !== undefined) {
		return "Track ahead is occupied by another train.";
	}
	return rem + segLength(graph, next);
}

function stepForward(ctx: RunnerContext, trainId: number): CommandResult {
	const train = requireControllableTrain(ctx, trainId, "step forward");
	if ("ok" in train) return train;
	if (train.control.mode !== "signaller")
		return fail("Take signaller control before stepping forward.");
	if (train.speed > 0)
		return fail("Train must be stopped before stepping forward.");
	if (!hasPower(train)) return fail(NO_POWER);
	const front = train.segs.at(-1);
	if (!front) return fail("Train is not on the railway.");

	const frontLen = segLength(ctx.graph, front);
	const rem = Math.max(0, frontLen - train.frontM);
	const dist =
		rem <= 0.05 ? stepDistanceAhead(ctx, train, front, frontLen, rem) : rem;
	if (typeof dist === "string") return fail(dist);

	train.control.order = { kind: "step", remainingM: dist };
	train.status = "waiting";
	train.wait = null;
	ctx.log.info(ctx.state.time, `${train.headcode} ordered to step forward`);
	return ok();
}

function passRed(ctx: RunnerContext, trainId: number): CommandResult {
	const train = requireControllableTrain(ctx, trainId, "move");
	if ("ok" in train) return train;
	if (train.control.mode !== "signaller")
		return fail("Take signaller control before passing a red signal.");
	if (train.speed > 0)
		return fail("Train must be stopped before passing a red signal.");
	if (!hasPower(train)) return fail(NO_POWER);

	const { graph, state } = ctx;
	const front = train.segs.at(-1);
	const next = front ? segJustAhead(ctx, train, front) : null;
	if (!next || !isFacingSignal(graph, next) || state.aspects[next.node] !== 0) {
		return fail("Train is not stopped at a red signal.");
	}

	train.control.allowedRedSignalNode = next.node;
	train.control.order = { kind: "move" };
	train.status = "waiting";
	train.wait = null;
	ctx.log.info(
		ctx.state.time,
		`${train.headcode} authorised to pass red signal at ${placeName(nodeOf(graph, next.node))}`,
	);
	return ok();
}

function repairTrain(ctx: RunnerContext, trainId: number): CommandResult {
	const train = requireControllableTrain(ctx, trainId, "be repaired");
	if ("ok" in train) return train;
	if (!train.failed) return fail("The train has not failed.");
	if (train.control.mode !== "signaller")
		return fail("Take signaller control before repairing the train.");
	if (train.speed > 0)
		return fail("Train must be stopped before it can be repaired.");

	train.failed = false;
	train.joinRefused = false;
	// why: an order given before the failure must not send it off again by itself.
	train.control.order = { kind: "stop" };
	train.status = "waiting";
	train.wait = "signaller";
	// why: a second failure at the same stop is worth a second line.
	train.working.heldReported = false;
	ctx.log.info(
		ctx.state.time,
		`${train.headcode} failure repaired at ${failurePlace(ctx.graph, train)}`,
	);
	return ok();
}

function removeTrain(ctx: RunnerContext, trainId: number): CommandResult {
	const train = findTrain(ctx, trainId);
	if (!train) return fail("Train not found.");
	if (!isWrecked(train)) {
		if (train.control.mode !== "signaller") {
			return fail("Take signaller control before removing a train.");
		}
		if (train.speed > 0) {
			return fail("Train must be stopped before removing it from the railway.");
		}
	}

	ctx.state.trains = ctx.state.trains.filter((t) => t !== train);
	markRunDone(ctx, train.id);
	const text = `${train.headcode} removed from railway by signaller`;
	ctx.log.info(ctx.state.time, text);
	emitIncident(ctx, train, "removed", text);
	return ok();
}

/** why: a front more than a metre short of the cell end has not reached the joint yet. */
const AT_JOINT_M = 1;

function segJustAhead(
	ctx: RunnerContext,
	train: Train,
	front: Seg,
): Seg | null {
	const rem = Math.max(0, segLength(ctx.graph, front) - train.frontM);
	return rem > AT_JOINT_M ? null : nextSeg(ctx.graph, ctx.state.lies, front);
}

/**
 * why: a front facing back along `next` has to turn round before it can join.
 * A rear already on `next` can be coupled to directly.
 */
function joinOrientation(other: Train, next: Seg): "front" | "rear" | null {
	const front = other.segs.at(-1);
	if (
		front &&
		sameSeg({ node: front.node, entry: front.exit, exit: front.entry }, next)
	) {
		return "front";
	}
	const [rear] = other.segs;
	return rear && sameSeg(rear, next) ? "rear" : null;
}

/** why: the menu offers a join from the same check that carries it out. */
export function trainJustAhead(
	ctx: RunnerContext,
	train: Train,
): { other: Train; next: Seg } | null {
	const front = train.segs.at(-1);
	const next = front ? segJustAhead(ctx, train, front) : null;
	if (!next) return null;
	const { graph, state } = ctx;
	const nextKey = occKeyOf(graph, next);
	const other = state.trains.find(
		(t) => t !== train && t.segs.some((s) => occKeyOf(graph, s) === nextKey),
	);
	return other ? { other, next } : null;
}

function signallerJoin(ctx: RunnerContext, trainId: number): CommandResult {
	const train = requireControllableTrain(ctx, trainId, "join another train");
	if ("ok" in train) return train;
	if (train.control.mode !== "signaller")
		return fail("Take signaller control before joining trains.");
	if (train.speed > 0) return fail("Train must be stopped before joining.");
	const front = train.segs.at(-1);
	if (!front) return fail("Train is not on the railway.");

	const ahead = trainJustAhead(ctx, train);
	if (!ahead) return fail("There is no train immediately ahead to join.");
	const { other, next } = ahead;
	if (isWrecked(other)) return fail(`Cannot join to a ${other.status} train.`);
	if (other.speed > 0)
		return fail("The train ahead must be stopped before joining.");
	if (other.control.mode !== "signaller") {
		return fail(
			"The train ahead must be under signaller control before joining.",
		);
	}

	const meets = joinOrientation(other, next);
	if (!meets) return fail("Cannot join trains at this track configuration.");
	if (meets === "front") reverse(ctx, other);

	const oldFrontLen = segLengthOf(ctx.graph, front);
	if (train.frontM < oldFrontLen) {
		train.frontM = oldFrontLen;
	}

	other.segs = [...train.segs, ...other.segs];
	mergeTrainInto(ctx, other, train);

	other.control = {
		mode: "signaller",
		order: { kind: "stop" },
		restoreLocation: other.control.restoreLocation,
		allowedRedSignalNode: null,
	};
	other.status = "waiting";
	other.wait = "signaller";
	ctx.log.info(ctx.state.time, `${train.headcode} joined to ${other.headcode}`);
	return ok();
}

/** why: a command carries no location of its own. It is worked at the last stop booked before it. */
function commandPlace(
	actions: readonly Action[],
	working: TrainWorking,
	index: number,
): string | null {
	const stops = actions
		.slice(working.index, index)
		.filter((a) => a.kind === "stop");
	return stops.at(-1)?.location ?? working.at;
}

/** why: the refusals are kept apart from the skip, so nothing about the train changes until all of them pass. */
function checkSkipTarget(
	ctx: RunnerContext,
	train: Train,
	toIndex: number,
): { target: Action } | CommandResult {
	const actions = actionsOf(ctx, train.working);
	const target = actions[toIndex];
	if (!target || toIndex <= train.working.index) {
		return fail("Invalid timetable step to skip to.");
	}
	if (isFinishAction(target)) {
		return fail("Cannot skip directly to a finish action.");
	}
	if (!isCommand(target)) return { target };
	const place = commandPlace(actions, train.working, toIndex);
	// why: only a dwelling train works commands, so one sent on its way would never get to this one.
	if (train.status !== "dwelling" || place !== train.working.at) {
		return fail(
			`That action happens at ${place ?? "a booked stop"}, and the train is not standing there.`,
		);
	}
	return { target };
}

function skipActions(
	ctx: RunnerContext,
	trainId: number,
	toIndex: number,
): CommandResult {
	const train = requireControllableTrain(
		ctx,
		trainId,
		"skip timetabled actions",
	);
	if ("ok" in train) return train;
	if (train.control.mode !== "timetable")
		return fail(
			"Restore timetable control before skipping timetabled actions.",
		);
	if (train.speed > 0)
		return fail("Train must be stopped before skipping timetabled actions.");
	if (train.working.done)
		return fail("Train has already finished its timetable.");

	const checked = checkSkipTarget(ctx, train, toIndex);
	if ("ok" in checked) return checked;
	const { target } = checked;

	const actions = actionsOf(ctx, train.working);
	const standing = actions[train.working.index];
	// why: RailOS leaves out the stop the train is already standing at, since its arrival is done.
	const arrived =
		train.status === "dwelling" &&
		standing?.kind === "stop" &&
		standing.depart !== undefined &&
		standing.location === train.working.at;
	ctx.state.counters.skippedEvents += countSignificant(
		actions.slice(train.working.index + (arrived ? 1 : 0), toIndex),
	);

	train.working.index = toIndex;
	train.working.done = false;
	train.working.heldReported = false;
	train.working.releaseAt = null;

	const here = frontLocation(ctx.graph, train);
	const staysAtStop =
		target.kind === "stop" &&
		here !== null &&
		target.location === here &&
		train.working.at === here;
	if (!staysAtStop && !isCommand(target)) {
		train.working.at = null;
		train.working.arrivedAt = null;
		if (train.status === "dwelling") {
			train.status = "waiting";
			train.wait = null;
		}
	}

	ctx.log.info(ctx.state.time, `${train.headcode} skipped timetabled actions`);
	return ok();
}

function checkBecomeNewServicePreconditions(
	ctx: RunnerContext,
	trainId: number,
):
	| {
			train: Train;
			here: string;
			targetRef: string;
			candidate: NonNullable<ReturnType<typeof availableFollowOnService>>;
	  }
	| CommandResult {
	const train = requireControllableTrain(ctx, trainId, "become a new service");
	if ("ok" in train) return train;
	if (train.control.mode !== "timetable") {
		return fail(
			"Restore timetable control before becoming the follow-on service.",
		);
	}
	if (train.speed > 0 || train.working.at === null) {
		return fail(
			"Train must be stopped at a location to become the follow-on service.",
		);
	}
	if (train.working.done) {
		return fail("Train has already finished its timetable.");
	}
	const target = handoverTarget(ctx, train);
	if (!target) return fail("This service has no follow-on service.");
	const candidate = availableFollowOnService(ctx, train);
	if (!candidate) {
		return fail(
			`Follow-on service ${target.ref} does not call at ${train.working.at}.`,
		);
	}
	return { train, here: train.working.at, targetRef: target.ref, candidate };
}

function becomeNewService(ctx: RunnerContext, trainId: number): CommandResult {
	const ready = checkBecomeNewServicePreconditions(ctx, trainId);
	if ("ok" in ready) return ready;
	const { train, here, targetRef, candidate } = ready;

	const actions = actionsOf(ctx, train.working);
	const oldIndex = train.working.index;
	const nextActions = ctx.services.get(candidate.rawRef)?.actions ?? [];
	// why: RailOS counts what is passed over in this service, then what is passed over in the follow-on before it reaches this stop.
	ctx.state.counters.skippedEvents +=
		countSignificant(actions.slice(oldIndex, candidate.finishIndex)) +
		countSignificant(nextActions.slice(1, candidate.matchIndex));
	const skippedReversals =
		actions
			.slice(oldIndex, candidate.finishIndex)
			.filter((a) => a.kind === "changeDirection").length +
		nextActions
			.slice(1, candidate.resumeIndex)
			.filter((a) => a.kind === "changeDirection").length;

	const oldHeadcode = train.headcode;
	const changed = becomeService(
		ctx,
		train,
		candidate.rawRef,
		here,
		`${oldHeadcode} became follow-on service ${candidate.nextRef} early at ${here}`,
		candidate.repeat,
		undefined,
		false,
	);
	if (!changed) return fail(`Follow-on service ${targetRef} not found.`);

	if (skippedReversals % 2 === 1) reverse(ctx, train);

	train.working.index = candidate.resumeIndex;
	train.working.at = here;
	train.working.arrivedAt = ctx.state.time;
	train.working.releaseAt = null;
	train.status = "dwelling";
	train.wait = null;
	return ok();
}

function validateReminderAction(
	ctx: RunnerContext,
	train: Train,
	index: number,
): CommandResult | null {
	const w = train.working;
	const a = actionsOf(ctx, w)[index];
	if (w.done || !a || index < w.index)
		return fail("That action has already happened or is not in the timetable.");
	if (a.kind === "finishJoin")
		return fail(
			"Reminders cannot be given for a join. Set one on 'joined by' for the joining train.",
		);
	if (a.warning)
		return fail(
			"There is already a warning at this action, so a reminder is not needed.",
		);
	return null;
}

function resolveReminderRow(
	ctx: RunnerContext,
	train: Train,
	index: number,
	departure: boolean,
): { departing: boolean; where: string } | CommandResult {
	const row = trainTimetableRows(ctx, train)[index];
	const split = row?.split;
	if (!split) {
		if (departure) return fail("That action has no separate departure.");
		const where = row ? [row.time, row.label].filter(Boolean).join(" ") : "";
		return { departing: false, where };
	}
	// why: once the train has arrived, RailOS lists only the departure of its stop.
	const departing =
		departure || (index === train.working.index && hasArrived(ctx, train));
	const shown = departing ? split.departure : split.arrival;
	return {
		departing,
		where: [shown.time, shown.label].filter(Boolean).join(" "),
	};
}

/** why: RailOS `ReminderListBoxMouseUp` (InterfaceUnit.cpp:14691). A reminder is never taken back, and setting it twice changes nothing. */
function setActionReminder(
	ctx: RunnerContext,
	trainId: number,
	index: number,
	departure: boolean,
): CommandResult {
	const train = requireControllableTrain(ctx, trainId, "be given a reminder");
	if ("ok" in train) return train;
	if (train.control.mode !== "timetable")
		return fail("Restore timetable control before setting a reminder.");
	const refusal = validateReminderAction(ctx, train, index);
	if (refusal) return refusal;
	const target = resolveReminderRow(ctx, train, index, departure);
	if ("ok" in target) return target;
	const { departing, where } = target;
	const ref = train.working.ref;
	if (
		train.actionReminders.some(
			(r) => r.ref === ref && r.index === index && r.departure === departing,
		)
	)
		return ok("A reminder is already set at this action.");
	train.actionReminders.push({ ref, index, departure: departing });
	ctx.log.info(
		ctx.state.time,
		`${train.headcode} Reminder set at event '${where}'.`,
	);
	return ok();
}

function setReminder(
	ctx: RunnerContext,
	trainId: number,
	reminder: string | null,
): CommandResult {
	const train = findTrain(ctx, trainId);
	if (!train) return fail("Train not found.");

	const trimmed = reminder?.trim() ?? "";
	train.reminder = trimmed.length > 0 ? trimmed : null;
	ctx.log.info(
		ctx.state.time,
		train.reminder
			? `${train.headcode} reminder set: "${train.reminder}"`
			: `${train.headcode} reminder cleared`,
	);
	return ok();
}
