/**
 * why: no I/O. A host feeds commands and timetable seconds and reads a view
 * back, so the same session does not depend on where it runs.
 */

import type { Map_ } from "../railway/map/map";
import type { Timetable } from "../railway/timetable/types";
import { changeCheck } from "../util/change-check";
import { callOn } from "./callingOn";
import { type Chances, RAILOS_CHANCES } from "./chances";
import {
	afterPause,
	afterRun,
	canJumpClock,
	clockJumpLogText,
	clockSpeedLogText,
	isJumpMinutes,
	isSpeed,
	SIM_DT,
} from "./clock";
import { handleTrainCommand } from "./control";
import { initialCrossings, toggleCrossing, workCrossings } from "./crossings";
import { setDelayMode } from "./delays";
import { repairDue, setFailureMode, signalFails } from "./failures";
import {
	buildGraph,
	isFacingSignal,
	nodeOf,
	placeName,
	type RailGraph,
	type Seg,
} from "./graph";
import { trackMaxLateness } from "./lateness";
import { PerformanceLog } from "./log";
import { acknowledge, isHeld } from "./messages";
import { holderOf, trainKeys } from "./occupancy";
import { seedRandom } from "./random";
import { cancelRoute } from "./routeCancel";
import { releaseLocks } from "./routeLock";
import {
	cancelFouledRoutes,
	cancelOnWrongEntry,
	checkRouteStart,
	commitPendingRoute,
	dropSingleCells,
	releaseUnder,
	releaseUpTo,
	setAllAutoRoutes,
	setRoute,
	togglePoints,
} from "./routes";
import { indexServices } from "./serviceIndex";
import { aspectInputs, computeAspects, recordDeparture } from "./signalling";
import {
	checkSnapshotFits,
	type EngineSnapshot,
	takeSnapshot,
} from "./snapshot";
import { plainTrackOf, restrictTrack } from "./speedRestrictions";
import {
	dispatchDue,
	expandRuns,
	onEnterLocation,
	onLeftRailway,
	onStopped,
	type RunnerContext,
	runDue,
	stopTarget,
	trainTimetableRows,
	workDwelling,
} from "./timetable";
import { emitIncident, reportIncident, type TrainEvent } from "./trainEvents";
import { failTrains, setTrainFailureRate } from "./trainFailures";
import { isWrecked, type MoveEvent, moveTrain } from "./trains";
import type {
	CommandResult,
	Counters,
	LogLine,
	SimCommand,
	SimState,
	SimView,
	SimViewChanges,
	Train,
	TrainTimetableRow,
} from "./types";
import { buildView, trackViewChanges } from "./view";

export interface EngineOptions {
	map: Map_;
	timetable: Timetable;
	/** why: resumes a saved session on the same railway and timetable instead of starting at prestart. */
	snapshot?: EngineSnapshot | undefined;
	/** why: for a new session's random events. A resumed one carries on with the generator it was saved with. */
	seed?: number;
	/** why: only tests change these, as RailOS's own are too rare to meet. */
	chances?: Partial<Chances>;
	/** why: called as each thing happens and kept nowhere, so a session nobody listens to pays nothing for it. */
	onEvent?: ((event: TrainEvent) => void) | undefined;
}

export interface FullLog {
	lines: LogLine[];
	/** why: true when the session was resumed from a snapshot that had already lost its first lines. */
	cut: boolean;
}

export interface Engine {
	readonly graph: RailGraph;
	readonly timetable: Timetable;
	/** why: the host and the tests read this to save. Writing it bypasses the commands. */
	readonly state: SimState;
	handle(cmd: SimCommand): CommandResult;
	/** why: `seconds` is timetable time, consumed in fixed `SIM_DT` steps. */
	advance(seconds: number): void;
	view(): SimView;
	/**
	 * why: a steady section is left out when it is the same as at the last call,
	 * or as when the engine was created. A client starts from `view()`.
	 */
	drainChanges(): SimViewChanges;
	/** why: oldest first, and only the lines since the last drain, so the host does not replay them. */
	drainLog(): LogLine[];
	/**
	 * why: only workings that changed since the last call, and every working on
	 * the first call. The rows are static, so unchanged ones are not resent.
	 */
	drainTimetables(): Record<number, TrainTimetableRow[]>;
	/** why: equal versions mean an equal view, so the host can skip a redraw. */
	readonly version: number;
	/** why: everything needed to resume this session later, including the log already shown. */
	snapshot(): EngineSnapshot;
	/** why: the snapshot and the page keep only the latest lines, and a file of the log wants all this engine has. */
	fullLog(): FullLog;
}

export function emptyCounters(): Counters {
	return {
		onTimeArrivals: 0,
		lateArrivals: 0,
		earlyArrivals: 0,
		totLateArrMins: 0,
		totEarlyArrMins: 0,
		onTimePasses: 0,
		latePasses: 0,
		earlyPasses: 0,
		totLatePassMins: 0,
		totEarlyPassMins: 0,
		onTimeDeps: 0,
		lateDeps: 0,
		totLateDepMins: 0,
		onTimeExits: 0,
		lateExits: 0,
		earlyExits: 0,
		totLateExitMins: 0,
		totEarlyExitMins: 0,
		missedStops: 0,
		otherMissedEvents: 0,
		skippedEvents: 0,
		unexpectedExits: 0,
		incorrectExits: 0,
		spads: 0,
		spadRisks: 0,
		derailments: 0,
		crashedTrains: 0,
		excessLcDownMins: 0,
		randomDelayMins: 0,
		trainFailures: 0,
	};
}

function initialState(
	graph: RailGraph,
	timetable: Timetable,
	seed: number,
): SimState {
	return {
		time: timetable.startTime,
		carry: 0,
		run: "prestart",
		speed: 1,
		lies: graph.nodes.map((n) => n.defaultLie),
		aspects: graph.nodes.map(() => 0),
		callingOnSignals: [],
		crossings: initialCrossings(graph),
		routes: [],
		pending: null,
		lockedRoutes: [],
		departures: [],
		nextRouteId: 1,
		trains: [],
		nextTrainId: 1,
		runs: expandRuns(timetable),
		takenOver: [],
		counters: emptyCounters(),
		random: seedRandom(seed),
		messages: [],
		nextMessageId: 1,
		delayMode: "none",
		lastDelayAt: null,
		trainFailureHours: 0,
		failureMode: "none",
		failures: [],
		trackCheckedAt: timetable.startTime,
	};
}

const ok: CommandResult = { ok: true };
const fail = (message: string): CommandResult => ({ ok: false, message });

function refreshEngineAspects(ctx: RunnerContext): void {
	const { graph, state } = ctx;
	if (!ctx.aspectInputsChanged(aspectInputs(state))) return;
	const occupied = trainKeys(graph, state.trains);
	state.aspects = computeAspects(graph, state, (route, i) => {
		const seg = route.segs[i];
		return seg !== undefined && holderOf(graph, occupied, seg) !== undefined;
	});
}

function locationOf(graph: RailGraph, seg: Seg): string | null {
	return nodeOf(graph, seg.node).location;
}

function handleEnteredEvent(
	ctx: RunnerContext,
	event: Extract<MoveEvent, { type: "entered" }>,
): void {
	const { graph, state, log } = ctx;
	const { train } = event;
	const cancelled = cancelOnWrongEntry(graph, state, event.seg, event.from);
	if (cancelled) {
		log.error(
			state.time,
			`${train.headcode} entered a route from the wrong end at ${placeName(nodeOf(graph, event.seg.node))}; the route was cancelled`,
		);
	}
	if (cancelFouledRoutes(graph, state, event.seg)) {
		log.error(
			state.time,
			`${train.headcode} ran onto track that crosses a route at ${placeName(nodeOf(graph, event.seg.node))}; the route was cancelled`,
		);
	}
	releaseUpTo(state, event.seg);
	const booked = train.control.mode === "timetable" && !event.calledOn;
	if (booked && isFacingSignal(graph, event.seg)) {
		signalFails(ctx, event.seg.node);
	}
	const location = locationOf(graph, event.seg);
	if (location && location !== locationOf(graph, event.from)) {
		onEnterLocation(ctx, train, location);
	}
}

type MishapEvent = Extract<
	MoveEvent,
	{ type: "crash" | "crossingCrash" | "bufferCrash" | "derailed" | "spad" }
>;

function wreck(train: Train, status: "crashed" | "derailed"): void {
	train.callingOn = false;
	train.status = status;
	train.speed = 0;
}

function handleMishap(ctx: RunnerContext, event: MishapEvent): void {
	const { graph, state, log } = ctx;
	const { train } = event;
	// why: another train may have run into this one earlier in the same step, and nothing after that matters to it.
	if (isWrecked(train) && event.type !== "crash") return;
	if (event.type === "crash") {
		const involved = [train, ...event.others];
		for (const t of involved) wreck(t, "crashed");
		state.counters.crashedTrains += involved.length;
		for (const other of event.others) {
			log.error(
				state.time,
				`CRASH: ${train.headcode} collided with ${other.headcode}`,
			);
		}
		const others = event.others.map((other) => other.headcode).join(", ");
		for (const t of involved) {
			emitIncident(
				ctx,
				t,
				"crash",
				`CRASH: ${train.headcode} collided with ${others}`,
			);
		}
		return;
	}
	const where = placeName(nodeOf(graph, event.seg.node));
	switch (event.type) {
		case "spad":
			train.callingOn = false;
			train.status = "spad";
			train.speed = 0;
			state.counters.spads++;
			reportIncident(
				ctx,
				train,
				"spad",
				`SPAD: ${train.headcode} PASSED SIGNAL AT DANGER at ${where}`,
			);
			return;
		case "derailed":
			wreck(train, "derailed");
			state.counters.derailments++;
			reportIncident(
				ctx,
				train,
				"derailment",
				`DERAILMENT: ${train.headcode} DERAILED at ${where}`,
			);
			return;
		case "bufferCrash":
			wreck(train, "crashed");
			state.counters.crashedTrains++;
			reportIncident(
				ctx,
				train,
				"crash",
				`CRASH: ${train.headcode} CRASHED INTO BUFFERS at ${where}`,
			);
			return;
		case "crossingCrash":
			wreck(train, "crashed");
			state.counters.crashedTrains++;
			reportIncident(
				ctx,
				train,
				"crash",
				`CRASH: ${train.headcode} CRASHED INTO ROAD TRAFFIC AT A LEVEL CROSSING at ${where}`,
			);
			return;
	}
}

function handleMoveEvent(ctx: RunnerContext, event: MoveEvent): void {
	const { state } = ctx;
	const { train } = event;
	switch (event.type) {
		case "entered":
			handleEnteredEvent(ctx, event);
			return;
		case "left":
			recordDeparture(ctx.graph, state, event.seg, train.speed);
			state.trains = state.trains.filter((t) => t !== train);
			onLeftRailway(ctx, train, event.seg);
			return;
		case "spad":
		case "crash":
		case "crossingCrash":
		case "bufferCrash":
		case "derailed":
			handleMishap(ctx, event);
			return;
		case "stopped":
			if (isWrecked(train)) return;
			train.callingOn = false;
			onStopped(ctx, train, event.reason);
			return;
	}
}

function stepEngine(ctx: RunnerContext): void {
	const { graph, state, log } = ctx;
	state.time += SIM_DT;
	repairDue(ctx);
	restrictTrack(ctx);
	releaseLocks(state);
	commitPendingRoute(graph, state);
	dropSingleCells(graph, state);
	workCrossings(graph, state, log);
	dispatchDue(ctx);
	failTrains(ctx);
	for (const train of state.trains) {
		if (train.status === "dwelling" && train.control.mode === "timetable") {
			workDwelling(ctx, train);
		}
	}
	refreshEngineAspects(ctx);
	const events: MoveEvent[] = [];
	for (const train of [...state.trains]) {
		moveTrain(graph, state, train, stopTarget(ctx, train), SIM_DT, events);
	}
	for (const event of events) handleMoveEvent(ctx, event);
	refreshEngineAspects(ctx);
}

function routeSimCommand(ctx: RunnerContext, cmd: SimCommand): CommandResult {
	const { graph, state, services } = ctx;
	const trainResult = handleTrainCommand(ctx, cmd);
	if (trainResult !== null) return trainResult;
	switch (cmd.type) {
		case "checkRouteStart":
			return checkRouteStart(graph, state, cmd.at, cmd.kind);
		case "setRoute":
			return setRoute(ctx, cmd.from, cmd.to, cmd.kind, cmd.via);
		case "setAllAutoRoutes":
			return setAllAutoRoutes(graph, state);
		case "callOn":
			return callOn(graph, state, services, cmd.at);
		case "cancelRoute":
			return cancelRoute(ctx, cmd.at, cmd.lock);
		case "togglePoints":
			return togglePoints(ctx, cmd.at);
		case "toggleCrossing":
			return toggleCrossing(graph, state, cmd.at);
		case "setDelayMode":
			return setDelayMode(ctx, cmd.mode);
		case "setTrainFailureRate":
			return setTrainFailureRate(ctx, cmd.hours);
		default:
			return fail("Unknown command.");
	}
}

function handleEngineCommand(
	ctx: RunnerContext,
	cmd: SimCommand,
): CommandResult {
	const { graph, state, log } = ctx;
	switch (cmd.type) {
		case "run": {
			const next = afterRun(state.run);
			if (!next) return fail("The clock is already running.");
			state.run = next;
			return ok;
		}
		case "pause": {
			const next = afterPause(state.run);
			if (!next) return fail("The clock is not running.");
			state.run = next;
			return ok;
		}
		case "setSpeed":
			if (!isSpeed(cmd.speed)) return fail("That is not a clock speed.");
			if (cmd.speed !== state.speed) {
				state.speed = cmd.speed;
				log.info(state.time, clockSpeedLogText(cmd.speed));
			}
			return ok;
		case "setFailureMode":
			setFailureMode(ctx, cmd.mode);
			return ok;
		case "jumpClock": {
			if (!isJumpMinutes(cmd.minutes)) return fail("That is not a clock jump.");
			if (!canJumpClock(state.run)) {
				return fail("The clock can only be moved while paused.");
			}
			const before = state.time;
			// why: only the time moves. Every stored time is absolute and compared with >=, so each one finishes on the next step and late services come on late, as in RailOS. `carry` is left alone.
			state.time += cmd.minutes * 60;
			// why: a lock that came due is released at once, so the saved state never holds one past its time.
			releaseLocks(state);
			// why: RailOS stamps the increment log with the pre-jump time (`PauseEntryRestartTime`).
			log.info(before, clockJumpLogText(cmd.minutes));
			return ok;
		}
		default: {
			const result = routeSimCommand(ctx, cmd);
			// why: before the clock starts, barriers move at once, so a cancelled route's crossings go straight back up.
			if (state.run === "prestart") workCrossings(graph, state, log);
			refreshEngineAspects(ctx);
			return result;
		}
	}
}

function drainEngineTimetables(
	ctx: RunnerContext,
	sentWorking: Map<number, string>,
): Record<number, TrainTimetableRow[]> {
	const rows: Record<number, TrainTimetableRow[]> = {};
	const live = new Set<number>();
	for (const t of ctx.state.trains) {
		live.add(t.id);
		const key = `${t.working.ref}#${t.working.repeat}`;
		if (sentWorking.get(t.id) === key) continue;
		sentWorking.set(t.id, key);
		rows[t.id] = trainTimetableRows(ctx, t);
	}
	for (const id of sentWorking.keys()) {
		if (!live.has(id)) sentWorking.delete(id);
	}
	return rows;
}

/**
 * why: a resumed session comes back paused, so the clock does not run on
 * before the signaller has seen the panel again.
 */
function resumedState(graph: RailGraph, snapshot: EngineSnapshot): SimState {
	checkSnapshotFits(graph, snapshot);
	const state = structuredClone(snapshot.state);
	if (state.run === "running") state.run = "paused";
	// why: sessions saved before routes were taken away under a train still hold the cells it stands on.
	for (const train of state.trains) releaseUnder(state, train);
	return state;
}

export function createEngine({
	map,
	timetable,
	snapshot,
	seed = 0,
	chances,
	onEvent,
}: EngineOptions): Engine {
	const graph = buildGraph(map);
	const state = snapshot
		? resumedState(graph, snapshot)
		: initialState(graph, timetable, seed);
	const log = new PerformanceLog(state.counters);
	if (snapshot) log.lines.push(...snapshot.log);
	const services = indexServices(timetable);
	const ctx: RunnerContext = {
		graph,
		state,
		services,
		runDue: runDue(state.runs, services),
		log,
		chances: { ...RAILOS_CHANCES, ...chances },
		plainTrack: plainTrackOf(graph),
		aspectInputsChanged: changeCheck(),
		onEvent,
	};
	const logCutBefore = snapshot?.logCut ?? false;
	const maxLateness = trackMaxLateness(log.lines, snapshot?.maxLateness);
	let drained = 0;
	let version = 0;
	/** why: keyed by train id, so a working whose rows have not changed is not sent again. */
	const sentWorking = new Map<number, string>();

	return {
		graph,
		timetable,
		state,
		get version() {
			return version;
		},
		handle(cmd) {
			version++;
			if (cmd.type === "acknowledge") return acknowledge(state, cmd.id);
			if (isHeld(state)) return fail("Close the message first.");
			return handleEngineCommand(ctx, cmd);
		},
		advance(seconds) {
			if (state.run !== "running" || isHeld(state)) return;
			state.carry += seconds;
			while (state.carry >= SIM_DT - 1e-9) {
				state.carry -= SIM_DT;
				version++;
				stepEngine(ctx);
				// why: time left over when a message stops the clock is dropped, or it would run in one go once the message is closed.
				if (isHeld(state)) state.carry = 0;
			}
		},
		view: () => buildView(ctx, maxLateness),
		drainChanges: trackViewChanges(ctx, maxLateness),
		snapshot: () => takeSnapshot(state, log.lines, maxLateness(), logCutBefore),
		fullLog: () => ({ lines: [...log.lines], cut: logCutBefore }),
		drainTimetables: () => drainEngineTimetables(ctx, sentWorking),
		drainLog() {
			const lines = log.lines.slice(drained);
			drained = log.lines.length;
			return lines;
		},
	};
}
