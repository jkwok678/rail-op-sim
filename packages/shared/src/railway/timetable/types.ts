/**
 * why: a service stays an ordered list of actions, the shape of a RailOS `.ttb`
 * line, because a split, a reversal, or a join is not a start plus stops. The
 * `.ttb` text is a codec; this object is what the editor and the validator share.
 */

import { isOneOf } from "../../util/is-one-of";
import type { SimTime } from "./time";

/**
 * why: grid cells in the app's coordinates. Element positions are these times
 * the map's `imageSize`, so nothing here stores the scale.
 */
export interface Cell {
	gx: number;
	gy: number;
}

/**
 * why: the last four characters are the headcode the train carries (`1A01`);
 * any prefix disambiguates two workings that share one.
 */
export type ServiceRef = string;

/** why: RailOS's field is eight characters wide. */
export const MAX_SERVICE_REF_LENGTH = 8;

/**
 * why: only the service that creates the train carries a spec. A takeover
 * inherits it and keeps a headcode.
 */
export interface TrainSpec {
	startSpeedKmh: number;
	maxSpeedKmh: number;
	massTonnes: number;
	brakeForceTonnes: number;
	powerKw: number;
	signallerSpeedKmh?: number;
}

/**
 * why: RailOS `R;mins;digits;count`. The engine expands repeats at run time so
 * editing a shuttle stays one row.
 */
export interface Repeat {
	intervalMinutes: number;
	/** why: added to the numeric tail of the headcode on each repeat, as RailOS does. */
	headcodeIncrement: number;
	count: number;
}

interface ActionBase {
	/** why: RailOS `[W]` announces the action to the signaller; it does not stop the train. */
	warning?: boolean;
}

/**
 * why: the rear/front pair is how RailOS records which way the train faces,
 * and those cells must be joined track. The other kinds reuse a train that is
 * already running, so they carry no cells.
 */
export type StartAction = ActionBase &
	(
		| {
				kind: "startNew";
				time: SimTime;
				rear: Cell;
				front: Cell;
				signallerControl?: boolean;
		  }
		| {
				kind: "startFromSplit";
				time: SimTime;
				fromRef: ServiceRef;
		  }
		| {
				/** why: this service takes over the train `fromRef` finished, rather than creating one. */
				kind: "startNewService";
				time: SimTime;
				fromRef: ServiceRef;
		  }
		| {
				kind: "startNewShuttle";
				time: SimTime;
				rear: Cell;
				front: Cell;
				/** why: the shuttle this one alternates with, not the service that fed it. */
				otherRef: ServiceRef;
		  }
		| {
				/**
				 * why: the first leg of a shuttle fed by a non-repeating service.
				 * `fromRef` is that feeder; `otherRef` is the service this one alternates with.
				 */
				kind: "startShuttle";
				time: SimTime;
				fromRef: ServiceRef;
				otherRef: ServiceRef;
		  }
		| {
				kind: "startFromShuttle";
				time: SimTime;
				fromRef: ServiceRef;
		  }
	);

/**
 * why: a stop with one time is RailOS `HH:MM;Location`. That time is a
 * departure at the service's first location and an arrival anywhere later.
 */
export type IntermediateAction = ActionBase &
	(
		| {
				kind: "stop";
				location: string;
				arrive?: SimTime;
				depart?: SimTime;
				/** why: the train may not leave until it has stood this long, even after the booked departure. */
				minDwellSeconds?: number;
		  }
		| { kind: "pass"; time: SimTime; location: string }
		| { kind: "changeDirection"; time: SimTime }
		| {
				/** why: `newRef` is the service the detached portion becomes. */
				kind: "frontSplit" | "rearSplit";
				time: SimTime;
				newRef: ServiceRef;
				/** why: how much of the train's mass goes with the detached portion, 1 to 99. Half when left out, as in RailOS. */
				massPercent?: number;
				/** why: the same for its power, 0 to 100, because either portion may have no engine. */
				powerPercent?: number;
		  }
		| {
				kind: "joinedBy";
				time: SimTime;
				otherRef: ServiceRef;
		  }
		| { kind: "changeDescription"; time: SimTime; description: string }
		| { kind: "changeMaxSpeed"; time: SimTime; maxSpeedKmh: number }
	);

/**
 * why: only `finishRemainHere` and `finishExit` end the train's day. The
 * others hand it to another service, so the train keeps running.
 */
export type FinishAction = ActionBase &
	(
		| {
				/** why: `nextRef` starts where this service stopped, on the same train. */
				kind: "finishNewService";
				time: SimTime;
				nextRef: ServiceRef;
		  }
		| {
				/** why: `otherRef` must be waiting with a `joinedBy`, or the couple has only one end. */
				kind: "finishJoin";
				time: SimTime;
				otherRef: ServiceRef;
		  }
		| {
				kind: "finishToShuttle";
				time: SimTime;
				nextRef: ServiceRef;
		  }
		| {
				/**
				 * why: the one finish with no time of its own. A train that stays
				 * put, under signaller control, is never late.
				 */
				kind: "finishRemainHere";
		  }
		| {
				/** why: any one of `exits` counts, so a diverted train can still finish. */
				kind: "finishExit";
				time: SimTime;
				exits: Cell[];
		  }
		| {
				/**
				 * why: the train repeats back to `otherRef` until the repeat count
				 * is exhausted, then terminates here.
				 */
				kind: "finishShuttleRemainHere";
				time: SimTime;
				otherRef: ServiceRef;
		  }
		| {
				kind: "finishShuttleNewService";
				time: SimTime;
				nextRef: ServiceRef;
				/** why: the shuttle this one was alternating with, distinct from the ordinary service `nextRef` it hands to. */
				otherRef: ServiceRef;
		  }
	);

export type Action = StartAction | IntermediateAction | FinishAction;

/**
 * why: an intersection, not `Extract`. `frontSplit` and `rearSplit` share one
 * member, and `Extract` would find neither.
 */
export type ActionOf<K extends Action["kind"]> = Action & { kind: K };

export const START_KINDS = [
	"startNew",
	"startFromSplit",
	"startNewService",
	"startNewShuttle",
	"startShuttle",
	"startFromShuttle",
] as const satisfies readonly StartAction["kind"][];

export const FINISH_KINDS = [
	"finishNewService",
	"finishJoin",
	"finishToShuttle",
	"finishRemainHere",
	"finishExit",
	"finishShuttleRemainHere",
	"finishShuttleNewService",
] as const satisfies readonly FinishAction["kind"][];

export const INTERMEDIATE_KINDS = [
	"stop",
	"pass",
	"changeDirection",
	"frontSplit",
	"rearSplit",
	"joinedBy",
	"changeDescription",
	"changeMaxSpeed",
] as const satisfies readonly IntermediateAction["kind"][];

export const SHUTTLE_KINDS = [
	"startNewShuttle",
	"startShuttle",
	"startFromShuttle",
	"finishToShuttle",
	"finishShuttleRemainHere",
	"finishShuttleNewService",
] as const;

/** why: these starts put a new train on the map, so the service must carry a `TrainSpec`. */
export const TRAIN_CREATING_KINDS = [
	"startNew",
	"startNewShuttle",
] as const satisfies readonly StartAction["kind"][];

export function isStartAction(action: Action): action is StartAction {
	return isOneOf(START_KINDS, action.kind);
}

export function isFinishAction(action: Action): action is FinishAction {
	return isOneOf(FINISH_KINDS, action.kind);
}

export function isIntermediateAction(
	action: Action,
): action is IntermediateAction {
	return isOneOf(INTERMEDIATE_KINDS, action.kind);
}

export function isShuttleAction(action: Action): boolean {
	return isOneOf(SHUTTLE_KINDS, action.kind);
}

export function createsTrain(action: Action): boolean {
	return isOneOf(TRAIN_CREATING_KINDS, action.kind);
}

/**
 * why: `null` for `finishRemainHere`, the one action with no booked time. A
 * train that stays put is never late.
 */
export function actionTime(action: Action): SimTime | null {
	if ("time" in action) return action.time;
	if (action.kind === "stop") return action.arrive ?? action.depart ?? null;
	return null;
}

/** why: a stop holds the train until its departure, so what follows is timed from there. */
export function actionEndTime(action: Action): SimTime | null {
	if (action.kind === "stop") return action.depart ?? action.arrive ?? null;
	return actionTime(action);
}

export function actionLocation(action: Action): string | null {
	if (action.kind === "stop" || action.kind === "pass") return action.location;
	return null;
}

/**
 * why: `actions` is a flat list, not `{ start, intermediates, finish }`, so the
 * editor can reorder and the validator can report a missing start. A shape
 * that makes the mistake unrepresentable also makes it unreportable.
 */
export interface Service {
	ref: ServiceRef;
	description?: string;
	/** why: required exactly when the first action creates the train. */
	train?: TrainSpec;
	actions: Action[];
	repeat?: Repeat;
}

export interface TimetableComment {
	/** why: without RailOS's leading star. */
	text: string;
	/** why: how many services come before it. A comment belongs to its place in the list, so deleting the first service under a heading keeps the heading. */
	above: number;
}

export interface Timetable {
	version: 1;
	title?: string;
	/** why: no service may start before this. It is RailOS's first `.ttb` line. */
	startTime: SimTime;
	services: Service[];
	comments?: TimetableComment[];
}
