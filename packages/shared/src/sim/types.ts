/**
 * why: plain data, with no classes and no cycles, so a state or a view can
 * cross `postMessage` unchanged.
 */

import type { SimTime } from "../railway/timetable/time";
import type { Cell, ServiceRef } from "../railway/timetable/types";
import type { DisruptionLevel, FailureKind, RepairBand } from "./disruptions";
import type { NodeId, Seg } from "./graph";
import type { RandomState } from "./random";

/** why: RailOS `Level2OperMode`: set up, running, or stopped part way. */
export type RunState = "prestart" | "running" | "paused";

/**
 * why: `auto` stays set after a train passes and the signals step back up
 * behind it; `preferred` and `unrestricted` release as the train passes.
 * `unrestricted` may use any connected track, not only preferred direction.
 */
export type RouteKind = "auto" | "preferred" | "unrestricted";

export interface Route {
	id: string;
	kind: RouteKind;
	segs: Seg[];
}

/** why: found, but not committed until `commitAt`, so the setting delay elapses first. */
export interface PendingRoute {
	route: Route;
	commitAt: SimTime;
	lies: [NodeId, number][];
}

/**
 * why: the latest train to leave at an exit by an automatic route. It still
 * holds signals back until it has run clear of the ones beyond the railway.
 */
export interface Departure {
	exit: NodeId;
	/** why: when the last signal before the exit clears to yellow, double yellow and green. */
	clearsAt: [SimTime, SimTime, SimTime];
}

/**
 * why: a route cancelled in front of a moving train. It no longer sets any signal,
 * but its track stays held until `releaseAt`, as RailOS approach locking does.
 */
export interface LockedRoute {
	route: Route;
	releaseAt: SimTime;
	/** why: the id of the route it was cut from. RailOS will not cancel the rest of that one until the lock ends. */
	partOf: string | null;
}

/**
 * why: after RailOS, `up` lets the road over and closes the railway, and
 * `down` does the opposite. While `lowering` or `raising`, the railway stays closed.
 */
export type BarrierState = "up" | "lowering" | "down" | "raising";

export interface CrossingState {
	barriers: BarrierState;
	/** why: when `lowering` or `raising` finishes and the barriers may change what they protect. */
	changeAt: SimTime;
	downSince: SimTime;
	/** why: a train has been over the crossing since the barriers went down, which changes the excess-down count. */
	trainSeen: boolean;
	/** why: lowered by a click, so it rises only by a click, as in RailOS. */
	manual: boolean;
	/** why: the idle-crossing warning has been logged for this spell, so it is not logged again on every step. */
	warned: boolean;
}

export type WaitReason =
	| "signal"
	| "train"
	| "buffers"
	| "station"
	| "signaller"
	| "power"
	| null;

export type TrainStatus =
	| "running"
	| "dwelling"
	| "waiting"
	| "spad"
	| "crashed"
	| "derailed"
	| "finished";

export type SignallerMode = "stop" | "move" | "step";

export type SignallerOrder =
	| { kind: "stop" }
	| { kind: "move" }
	| { kind: "step"; remainingM: number };

export type TrainControl =
	| { mode: "timetable" }
	| {
			mode: "signaller";
			order: SignallerOrder;
			/**
			 * why: the named location where control was taken while stopped, so
			 * restoring the timetable can resume there. Null when taken en route
			 * or the train was created under signaller control.
			 */
			restoreLocation: string | null;
			/** why: the facing signal this train may pass at danger, once. */
			allowedRedSignalNode: NodeId | null;
	  };

/** why: the action of one service, by its place in that service's list. */
export interface ActionReminder {
	ref: ServiceRef;
	index: number;
	/** why: RailOS lists the arrival and the departure of one stop apart, so either can be chosen. */
	departure: boolean;
}

export interface TrainWorking {
	ref: ServiceRef;
	repeat: number;
	/** why: the next action, not the one in progress. */
	index: number;
	at: string | null;
	arrivedAt: SimTime | null;
	lastActionAt: SimTime;
	/** why: null until the dwell has been worked out; the train must not leave `at` before it. */
	releaseAt: SimTime | null;
	/**
	 * why: seconds added on top of a stop's minimum dwell. A front split adds
	 * enough for the rear portion to let the front leave first.
	 */
	extraDwell: number;
	/** why: a hold for this action is logged once. */
	heldReported: boolean;
	done: boolean;
}

export interface Train {
	id: number;
	headcode: string;
	description: string;
	massKg: number;
	/** why: the engine's own output, as the timetable gives it. Less than this reaches the rail. */
	powerW: number;
	/** why: no power until repaired, but it keeps its place in the timetable. */
	failed: boolean;
	/** why: RailOS says a failed train cannot join another once, and not again until it is repaired. */
	joinRefused: boolean;
	/** why: full-service deceleration, in m/s². */
	brakeRate: number;
	maxSpeed: number;
	/** why: metres per second under signaller control, or null when the train is uncapped. */
	signallerMaxSpeed: number | null;
	lengthM: number;
	/** why: occupied segments, rear first. The front is the last one. */
	segs: Seg[];
	/** why: metres the front has run into the last segment, so the rear can be placed `TRAIN_CELLS` behind it. */
	frontM: number;
	/** why: metres per second. The view converts this to km/h. */
	speed: number;
	status: TrainStatus;
	wait: WaitReason;
	control: TrainControl;
	reminder: string | null;
	/** why: RailOS `Reminder` on an action. Each is dropped when it fires, so it is not raised again on a repeat. */
	actionReminders: ActionReminder[];
	/** why: the train may be called on past the protecting red signal. */
	callingOnAllowed: boolean;
	/** why: advancing under calling-on authority, which caps speed. */
	callingOn: boolean;
	/** why: the red signal this train was called on past. Cleared once the train has entered past it. */
	allowedCallOnNode: NodeId | null;
	/** why: seconds of random delay the train still has. It goes with it to later stops, and into its next service. */
	delayS: number;
	working: TrainWorking;
}

export type LogLevel = "info" | "warning" | "error";

export interface LogLine {
	time: SimTime;
	level: LogLevel;
	text: string;
	/** why: set only on a line RailOS also shows over the map. Sessions saved before this have none, so they replay nothing. */
	screen?: string | undefined;
}

/** why: a message box in RailOS. The clock waits until the player closes it. */
export interface SimMessage {
	id: number;
	text: string;
}

/** why: what failed follows from the node, so it is not said here. */
export interface Failure {
	node: NodeId;
	failedAt: SimTime;
	repairAt: SimTime;
}

/** why: RailOS performance counters. Minutes are whole minutes, matching the operate display. */
export interface Counters {
	onTimeArrivals: number;
	lateArrivals: number;
	earlyArrivals: number;
	totLateArrMins: number;
	totEarlyArrMins: number;
	onTimePasses: number;
	latePasses: number;
	earlyPasses: number;
	totLatePassMins: number;
	totEarlyPassMins: number;
	onTimeDeps: number;
	lateDeps: number;
	totLateDepMins: number;
	onTimeExits: number;
	lateExits: number;
	earlyExits: number;
	totLateExitMins: number;
	totEarlyExitMins: number;
	missedStops: number;
	otherMissedEvents: number;
	/** why: RailOS `SkippedTTEvents`, the significant events a train was moved past by a skip or an early follow-on. */
	skippedEvents: number;
	unexpectedExits: number;
	incorrectExits: number;
	spads: number;
	/** why: routes locked in front of a moving train. Each put a signal back to red that the train may not stop at. */
	spadRisks: number;
	derailments: number;
	crashedTrains: number;
	/**
	 * why: minutes the barriers were down beyond the traffic. All of a down
	 * spell with no train over the crossing counts, otherwise only the time
	 * past the allowance.
	 */
	excessLcDownMins: number;
	/** why: the random delay each train had as it departed. The score takes it off the lateness, as it is not the player's fault. */
	randomDelayMins: number;
	trainFailures: number;
}

/**
 * why: what the score needs that moves with the clock. Late locations and
 * barriers still down are kept as the times they were booked or went down, so
 * this changes when one is reached or becomes due, and not every second.
 */
export interface ScoringBasis {
	/** why: arrivals booked before now that a running train, or a service not yet started, has not reached. */
	unreached: {
		count: number;
		/** why: seconds, summed, so the minutes late at any clock time are `(count * time - bookedSum) / 60`. */
		bookedSum: number;
	};
	/** why: when each crossing now down went down, as the summary charges a spell still going. */
	crossingsDownSince: SimTime[];
	maxLateness: MaxLateness;
}

/** why: RailOS reads this off the log. `line` is the whole log line, and null while there is none. */
export interface MaxLateness {
	mins: number;
	line: string | null;
}

/** why: one repeat of a service that creates its own train. A takeover has no run of its own. */
export interface ServiceRun {
	ref: ServiceRef;
	repeat: number;
	status: "pending" | "running" | "done";
	/** why: a blocked entry is logged once. */
	blockedReported: boolean;
	trainId: number | null;
}

/** why: one repeat of a service, the unit RailOS keeps a `RunningEntry` for. */
export interface WorkingRef {
	ref: ServiceRef;
	repeat: number;
}

export interface SimState {
	/** why: seconds since 00:00 on day one, the same clock as a timetable `SimTime`. */
	time: SimTime;
	/**
	 * why: timetable seconds advanced but not yet stepped, as `advance` only
	 * steps in whole `SIM_DT`s. Saved, so a resumed session steps on the same ticks.
	 */
	carry: number;
	run: RunState;
	speed: number;
	/** why: the rail each switch lies on, indexed by node, because a route locks points before the train arrives. */
	lies: number[];
	/** why: 0 red, 1 yellow, 2 double yellow, 3 green. A higher value is less restrictive. */
	aspects: number[];
	/** why: signals currently showing calling-on, which is authority past a red and not a fourth aspect. */
	callingOnSignals: NodeId[];
	/** why: parallel to the graph's crossings, so a crossing is addressed by that index. */
	crossings: CrossingState[];
	routes: Route[];
	pending: PendingRoute | null;
	/** why: kept apart from `routes`, so no signal can ever clear along locked track. */
	lockedRoutes: LockedRoute[];
	/** why: at most one per exit. One whose times have all passed changes nothing. */
	departures: Departure[];
	nextRouteId: number;
	trains: Train[];
	nextTrainId: number;
	runs: ServiceRun[];
	/**
	 * why: the repeats a train took over rather than created, as RailOS sets
	 * `RunningEntry` for those too. The score counts the others as not started.
	 * Null in a session saved before this was kept, as which were taken is not known.
	 */
	takenOver: WorkingRef[] | null;
	counters: Counters;
	/** why: in the state, so a replay or a resumed session draws the same numbers. */
	random: RandomState;
	/** why: oldest first. While there is one, the engine takes no steps. */
	messages: SimMessage[];
	nextMessageId: number;
	delayMode: DisruptionLevel;
	/** why: a delay to any train rules out another for five minutes. */
	lastDelayAt: SimTime | null;
	/** why: the mean hours between failures of one train, or 0 for never. */
	trainFailureHours: number;
	/** why: how often points, signals and track fail. Trains have a setting of their own. */
	failureMode: DisruptionLevel;
	failures: Failure[];
	/** why: a restriction is rolled for once a minute, so a save must say when it last was. */
	trackCheckedAt: SimTime;
}

export type SimCommand =
	| { type: "run" }
	| { type: "pause" }
	| { type: "setSpeed"; speed: number }
	| { type: "jumpClock"; minutes: number }
	| { type: "acknowledge"; id: number }
	| { type: "setDelayMode"; mode: DisruptionLevel }
	| { type: "setFailureMode"; mode: DisruptionLevel }
	| { type: "checkRouteStart"; at: Cell; kind: RouteKind }
	| {
			type: "setRoute";
			from: Cell;
			to: Cell;
			kind: RouteKind;
			/** why: tracks the signaller pinned, in order, so the search goes the way they mean. */
			via: Cell[];
	  }
	| { type: "setAllAutoRoutes" }
	| { type: "callOn"; at: Cell }
	| {
			type: "cancelRoute";
			at: Cell;
			/** why: when a moving train is on the route or coming towards it, hold the track for two minutes instead of refusing. */
			lock?: boolean | undefined;
	  }
	| { type: "togglePoints"; at: Cell }
	| { type: "toggleCrossing"; at: Cell }
	| { type: "takeControl"; trainId: number }
	| { type: "restoreTimetable"; trainId: number }
	| { type: "moveForwards"; trainId: number }
	| { type: "stop"; trainId: number }
	| { type: "changeDirection"; trainId: number }
	| { type: "stepForward"; trainId: number }
	| { type: "passRed"; trainId: number }
	| { type: "removeTrain"; trainId: number }
	| { type: "signallerJoin"; trainId: number }
	| { type: "skipActions"; trainId: number; toIndex: number }
	| { type: "becomeNewService"; trainId: number }
	| { type: "setReminder"; trainId: number; reminder: string | null }
	| {
			type: "setActionReminder";
			trainId: number;
			index: number;
			/** why: for a stop with two different times, remind at the departure and not the arrival. */
			departure: boolean;
	  }
	| { type: "setTrainFailureRate"; hours: number }
	| { type: "repairTrain"; trainId: number };

/**
 * why: a refusal always carries a message; a success only does when there is something to say.
 * `canLock` is set on the one refusal that sending the same cancel again with `lock: true` would turn into a lock, so a client need not read the message to know.
 * `announced` is set when a message box and the warnings already say the same, so a client need not say it again.
 */
export type CommandResult =
	| { ok: true; message?: string }
	| { ok: false; message: string; canLock?: true; announced?: true };

export interface ViewSeg {
	gx: number;
	gy: number;
	entry: number;
	exit: number;
	/** why: fraction of the way from `entry` to `exit`, so the renderer can clip a partially occupied cell. */
	from: number;
	to: number;
}

/** why: formatted once. A working's booked rows do not change as the clock advances. */
export interface TrainTimetableRow {
	time: string | null;
	label: string;
	/** why: RailOS lists a stop with two different times as two rows, and a reminder can go on either. */
	split?:
		| { arrival: TrainTimetableRow; departure: TrainTimetableRow }
		| undefined;
}

export type TrainTimetableState = "done" | "next" | "upcoming";

export interface TrainTimetableEntry extends TrainTimetableRow {
	state: TrainTimetableState;
}

export interface TrainView {
	id: number;
	headcode: string;
	/** why: left out when the headcode already says it all, so most trains send nothing extra. */
	longServiceRef?: string;
	description: string;
	status: TrainStatus;
	wait: WaitReason;
	speedKmh: number;
	/** why: rear first. The front is the `to` end of the last segment. */
	segs: ViewSeg[];
	next: string;
	/** why: rows for this index come from `drainTimetables`, which is not on the view. */
	timetableIndex: number;
	/** why: the train is at the stop its next action names, so only the departure is still to come. */
	arrived: boolean;
	/** why: together with `status`, decides whether a step is done, next, or still to come. */
	workingDone: boolean;
	signallerControl: boolean;
	signallerMode: SignallerMode;
	canRestoreTimetable: boolean;
	/** why: the follow-on the train can become early, while it is still here. Null when it cannot. */
	followOnServiceRef: string | null;
	reminder: string | null;
	callingOnAllowed: boolean;
	/** why: whole minutes, and left out under one, as most trains have none. */
	randomDelayMins?: number;
	failed: boolean;
	/** why: `wait` says "power" for a train without any, which hides the train it could join. Left out when there is none. */
	trainAhead?: true;
}

/** why: one per exit, the earliest run still to enter there, so the view stays small however long the timetable is. */
export interface ExitArrivalView {
	gx: number;
	gy: number;
	headcode: string;
	description: string;
	due: SimTime;
}

/** why: a run still to start, from anywhere on the railway, so more than one can share an entry. */
export interface UpcomingTrainView extends WorkingRef {
	headcode: string;
	description: string;
	due: SimTime;
	/** why: where the rear starts, to show on the map. */
	gx: number;
	gy: number;
	from: string;
	rows: TrainTimetableRow[];
}

/** why: kept to what is displayed, so the list is only sent again when it reads differently. */
export interface ActionDueView {
	headcode: string;
	/** why: whole minutes, so 0 is under a minute. */
	due: "now" | number;
	/** why: a train's cell would change as it runs, so it is found by its id. One still to enter has only its exit. */
	where: { trainId: number } | Cell;
	/** why: marks a train with a random delay. Left out otherwise. */
	delayed?: true;
}

/** why: the settings for things going wrong, which the player sees and changes in one place. */
export interface DisruptionsView {
	delays: DisruptionLevel;
	trainFailureHours: number;
	failures: DisruptionLevel;
}

export interface FailureView {
	gx: number;
	gy: number;
	kind: FailureKind;
	/** why: a band and not a time, so it is only sent again when it reads differently. */
	repair: RepairBand;
}

export interface SimView {
	time: SimTime;
	run: RunState;
	speed: number;
	/** why: only the oldest, as they are shown one after the other. */
	message: SimMessage | null;
	signals: {
		gx: number;
		gy: number;
		subtype: string;
		/** why: same scale as `SimState.aspects`: 0 red through 3 green. */
		aspect: number;
		aspects: number;
		callingOn: boolean;
		failed: boolean;
	}[];
	/** why: `a`–`b` is the rail the points lie on, which is what the route locked. */
	points: { gx: number; gy: number; subtype: string; a: number; b: number }[];
	levelCrossings: {
		subtype: string;
		cells: { gx: number; gy: number }[];
		barriers: BarrierState;
		manual: boolean;
		/** why: lowered by hand and left with no route or train over it, which the signaller is reminded of. */
		forgotten: boolean;
	}[];
	routes: { id: string; kind: RouteKind; segs: ViewSeg[] }[];
	/** why: track held after a cancel in front of a moving train, until `releaseAt` in timetable time. */
	lockedRoutes: { id: string; segs: ViewSeg[]; releaseAt: SimTime }[];
	pendingRoute: { kind: RouteKind; segs: ViewSeg[] } | null;
	trains: TrainView[];
	arrivals: ExitArrivalView[];
	/** why: soonest first. */
	upcoming: UpcomingTrainView[];
	/** why: soonest first. */
	actionsDue: ActionDueView[];
	counters: Counters;
	scoring: ScoringBasis;
	disruptions: DisruptionsView;
	failures: FailureView[];
}

/** why: these sit still for most of a session, while the clock, trains and counters move on nearly every step. */
type SteadySection =
	| "signals"
	| "points"
	| "levelCrossings"
	| "routes"
	| "lockedRoutes"
	| "pendingRoute"
	| "arrivals"
	| "upcoming"
	| "actionsDue"
	| "scoring"
	| "disruptions"
	| "failures";

/** why: laid over the view it follows, this gives the next one. A steady section that is missing has not changed. */
export type SimViewChanges = Omit<SimView, SteadySection> &
	Partial<Pick<SimView, SteadySection>>;
