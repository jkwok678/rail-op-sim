import type { Map_ } from "../railway/map/map";
import { repeatHeadcode, repeatOffset } from "../railway/timetable/repeats";
import type { SimTime } from "../railway/timetable/time";
import {
	type Action,
	actionEndTime,
	actionLocation,
	actionTime,
	type Cell,
	isStartAction,
	type ServiceRef,
	type Timetable,
} from "../railway/timetable/types";
import type { DisruptionLevel } from "./disruptions";
import { createEngine, type Engine } from "./engine";
import { nodeAt, nodeOf, type RailGraph } from "./graph";
import { overdueTakeovers, type ServiceRepeat } from "./lateness";
import { performanceAt, type Score } from "./score";
import { indexServices, type ServiceIndex } from "./serviceIndex";
import { Signaller } from "./signaller";
import {
	INCIDENT_KINDS,
	type IncidentKind,
	type TrainEvent,
} from "./trainEvents";
import { isWrecked } from "./trains";
import type { Train, WaitReason } from "./types";

const DEFAULT_DURATION_MINUTES = 60;
const DEFAULT_MAX_WALL_MS = 10_000;
const DEFAULT_SEED = 1;
const MIN_FULL_MINUTES = 60;
const FULL_BUFFER_MINUTES = 15;
/** why: long enough to smooth UI updates without spamming progress messages. */
const PROGRESS_EVERY_S = 30;
/** why: three minutes matches the point where a stand stops looking like normal headway. */
const STUCK_THRESHOLD_S = 180;
const WORST_LATE_LIMIT = 10;
const STUCK_TRAIN_LIMIT = 10;
const UNREACHED_LIMIT = 10;
const TOP_REFUSAL_LIMIT = 5;
const INCIDENT_LIMIT = 20;

export const PLAYTEST_CAVEAT =
	"Automated playtest uses preferred directions only and does not set unrestricted routes.";

export interface PlaytestProgress {
	currentTime: SimTime;
	startTime: SimTime;
	endTime: SimTime;
	fraction: number;
	trainsRunning: number;
	elapsedWallMs: number;
}

export interface PlaytestOptions {
	startTime?: SimTime;
	durationMinutes?: number | "full";
	/** why: null is no limit, for a run someone is watching and can cancel. */
	maxWallMs?: number | null;
	seed?: number;
	disruptions?: DisruptionLevel;
	onProgress?: (progress: PlaytestProgress) => void;
	shouldAbort?: () => boolean;
	now?: () => number;
}

export interface PlaytestRunner {
	readonly done: boolean;
	step(maxSteps?: number): boolean;
	abort(): PlaytestReport;
	finish(): PlaytestReport;
}

export interface PlaytestWindow {
	startTime: SimTime;
	endTime: SimTime;
	reachedTime: SimTime;
	truncated: boolean;
	aborted: boolean;
}

export interface PlaytestCounts {
	onTimeArrivals: number;
	lateArrivals: number;
	earlyArrivals: number;
	onTimeDeps: number;
	lateDeps: number;
	onTimeExits: number;
	lateExits: number;
	earlyExits: number;
	missedStops: number;
	spads: number;
	crashes: number;
	derailments: number;
	trainsStarted: number;
	trainsFinished: number;
	trainsRemoved: number;
}

export interface LateEvent {
	ref: ServiceRef;
	headcode: string;
	location: string;
	booked: SimTime;
	actual: SimTime;
	lateMins: number;
}

export interface StuckTrain {
	ref: ServiceRef;
	headcode: string;
	cell: Cell;
	nearLocation: string | null;
	waitReason: Exclude<WaitReason, null> | "entry";
	waitedMins: number;
}

export interface UnreachedEntry {
	ref: ServiceRef;
	headcode: string;
	status: "pending" | "running";
	location: string | null;
	booked: SimTime;
}

export interface Incident {
	kind: IncidentKind;
	time: SimTime;
	ref: ServiceRef;
	headcode: string;
	cell: Cell | null;
	nearLocation: string | null;
	message: string;
}

export interface RefusalSummary {
	command: string;
	count: number;
}

export interface PlaytestReport {
	window: PlaytestWindow;
	score: Score;
	/** why: worst kind first, so a cap never hides a crash behind missed stops. */
	incidents: { count: number; items: Incident[] };
	counts: PlaytestCounts;
	worstLate: LateEvent[];
	stuckTrains: StuckTrain[];
	/** why: only what was already due when the run ended. */
	unreached: { count: number; items: UnreachedEntry[] };
	topRefusals: RefusalSummary[];
	caveat: string;
}

interface ActiveWait {
	ref: ServiceRef;
	headcode: string;
	startedAt: SimTime;
	reason: Exclude<WaitReason, null>;
	cell: Cell;
	nearLocation: string | null;
}

interface PeakStuck extends StuckTrain {
	waitedS: number;
}

/** why: stepping in 0.1s increments accumulates tiny float error just below a whole second. */
const toSeconds = (time: number): SimTime => Math.floor(time + 1e-4);

const toMinutes = (seconds: number): number =>
	Math.round((seconds / 60) * 10) / 10;

export function estimateTimetableDurationMinutes(
	timetable: Timetable,
	startTime: SimTime = timetable.startTime,
): number {
	let latest = startTime;
	for (const service of timetable.services) {
		const offset = repeatOffset(service, service.repeat?.count ?? 0);
		for (const action of service.actions) {
			const end = actionEndTime(action);
			if (end === null) continue;
			const at = end + offset;
			if (at > latest) latest = at;
		}
	}
	const rawMinutes = Math.ceil((latest - startTime) / 60) + FULL_BUFFER_MINUTES;
	return Math.max(MIN_FULL_MINUTES, rawMinutes);
}

/** why: a service that began before the window has nowhere to be placed, and one formed from its train has no train to take over. */
function windowTimetable(timetable: Timetable, startTime: SimTime): Timetable {
	if (startTime <= timetable.startTime) return timetable;
	const index = indexServices(timetable);
	const known = new Map<ServiceRef, boolean>();
	const runs = (ref: ServiceRef): boolean => {
		const seen = known.get(ref);
		if (seen !== undefined) return seen;
		// why: set before looking back, so services that name each other cannot loop.
		known.set(ref, false);
		const start = index.get(ref)?.actions[0];
		const kept =
			start !== undefined &&
			isStartAction(start) &&
			start.time >= startTime &&
			(!("fromRef" in start) || runs(start.fromRef));
		known.set(ref, kept);
		return kept;
	};
	return {
		...timetable,
		startTime,
		services: timetable.services.filter(({ ref }) => runs(ref)),
	};
}

function lateEventOf(event: TrainEvent): LateEvent | null {
	if (event.type !== "timed" || event.kind === "pass") return null;
	const { train, place, booked, lateMins, time } = event;
	if (lateMins <= 0) return null;
	return {
		ref: train.working.ref,
		headcode: train.headcode,
		location: place,
		booked,
		actual: toSeconds(time),
		lateMins,
	};
}

/** why: null for a wreck being cleared away, as its crash is already an incident. */
function incidentOf(graph: RailGraph, event: TrainEvent): Incident | null {
	if (event.type !== "incident") return null;
	const { train, kind, time, text } = event;
	if (kind === "removed" && isWrecked(train)) return null;
	const node = event.node === null ? null : nodeOf(graph, event.node);
	return {
		kind,
		time: toSeconds(time),
		ref: train.working.ref,
		headcode: train.headcode,
		cell: node?.cell ?? null,
		nearLocation: node?.location ?? null,
		message: text,
	};
}

function worstIncidents(incidents: readonly Incident[]): Incident[] {
	return [...incidents]
		.sort(
			(a, b) =>
				INCIDENT_KINDS.indexOf(a.kind) - INCIDENT_KINDS.indexOf(b.kind) ||
				a.time - b.time,
		)
		.slice(0, INCIDENT_LIMIT);
}

function isStuckWaiting(train: Train, now: SimTime): boolean {
	if (train.speed > 0 || train.wait === null || train.wait === "station") {
		return false;
	}
	if (train.status === "waiting") return true;
	return (
		train.status === "dwelling" &&
		train.working.releaseAt !== null &&
		now >= train.working.releaseAt
	);
}

function updatePeakStuck(
	peakStuck: Map<number, PeakStuck>,
	trainId: number,
	wait: ActiveWait,
	waitedS: number,
): void {
	if (waitedS <= STUCK_THRESHOLD_S) return;
	const prev = peakStuck.get(trainId);
	if (prev && waitedS < prev.waitedS) return;
	peakStuck.set(trainId, {
		ref: wait.ref,
		headcode: wait.headcode,
		cell: wait.cell,
		nearLocation: wait.nearLocation,
		waitReason: wait.reason,
		waitedMins: toMinutes(waitedS),
		waitedS,
	});
}

function recordTrainWait(
	engine: Engine,
	train: Train,
	activeWaits: Map<number, ActiveWait>,
	peakStuck: Map<number, PeakStuck>,
): void {
	const now = engine.state.time;
	if (
		isWrecked(train) ||
		train.status === "finished" ||
		// why: a train that has ended its last service is meant to stand there.
		train.working.done ||
		!isStuckWaiting(train, now) ||
		train.wait === null
	) {
		activeWaits.delete(train.id);
		return;
	}
	const front = train.segs.at(-1);
	const node = front ? nodeOf(engine.graph, front.node) : null;
	const startedAt = activeWaits.get(train.id)?.startedAt ?? now;
	const wait: ActiveWait = {
		ref: train.working.ref,
		headcode: train.headcode,
		startedAt,
		reason: train.wait,
		cell: node?.cell ?? { gx: 0, gy: 0 },
		nearLocation: node?.location ?? null,
	};
	activeWaits.set(train.id, wait);
	updatePeakStuck(peakStuck, train.id, wait, now - startedAt);
}

function updateStuckTracking(
	engine: Engine,
	activeWaits: Map<number, ActiveWait>,
	peakStuck: Map<number, PeakStuck>,
): void {
	const liveIds = new Set<number>();
	for (const train of engine.state.trains) {
		liveIds.add(train.id);
		recordTrainWait(engine, train, activeWaits, peakStuck);
	}
	for (const id of activeWaits.keys()) {
		if (!liveIds.has(id)) activeWaits.delete(id);
	}
}

function collectPendingStuck(
	engine: Engine,
	services: ServiceIndex,
	reachedTime: SimTime,
): PeakStuck[] {
	const stuck: PeakStuck[] = [];
	for (const run of engine.state.runs) {
		if (run.status !== "pending") continue;
		const service = services.get(run.ref);
		const start = service?.actions[0];
		if (!service || !start || !("rear" in start)) continue;
		const due = start.time + repeatOffset(service, run.repeat);
		const waitedS = reachedTime - due;
		if (waitedS <= STUCK_THRESHOLD_S) continue;
		const nodeId = nodeAt(engine.graph, start.rear);
		stuck.push({
			ref: run.ref,
			headcode: repeatHeadcode(service, run.repeat),
			cell: start.rear,
			nearLocation:
				nodeId === null ? null : nodeOf(engine.graph, nodeId).location,
			waitReason: "entry",
			waitedMins: toMinutes(waitedS),
			waitedS,
		});
	}
	return stuck;
}

function notStartedEntry(
	graph: RailGraph,
	{ service, repeat }: ServiceRepeat,
): UnreachedEntry | null {
	const start = service.actions[0];
	const time = start ? actionTime(start) : null;
	if (!start || time === null) return null;
	const node = "rear" in start ? nodeAt(graph, start.rear) : null;
	return {
		ref: service.ref,
		headcode: repeatHeadcode(service, repeat),
		status: "pending",
		location: node === null ? null : nodeOf(graph, node).location,
		booked: time + repeatOffset(service, repeat),
	};
}

function pendingRuns(
	{ state }: Engine,
	services: ServiceIndex,
): ServiceRepeat[] {
	return state.runs.flatMap(({ status, ref, repeat }) => {
		const service = status === "pending" ? services.get(ref) : undefined;
		return service ? [{ service, repeat }] : [];
	});
}

function nextBookedTime(train: Train, nextAction: Action): SimTime | null {
	if (nextAction.kind === "stop" && train.working.at === nextAction.location) {
		return nextAction.depart ?? nextAction.arrive ?? null;
	}
	return actionTime(nextAction);
}

function runningEntry(
	engine: Engine,
	services: ServiceIndex,
	train: Train,
): UnreachedEntry | null {
	const { ref, repeat, index, done } = train.working;
	const service = services.get(ref);
	const next = service?.actions[index];
	const time = next ? nextBookedTime(train, next) : null;
	if (done || !service || !next || time === null) return null;
	const front = train.segs.at(-1);
	return {
		ref,
		headcode: train.headcode,
		status: "running",
		location:
			actionLocation(next) ??
			(front ? nodeOf(engine.graph, front.node).location : null),
		booked: time + repeatOffset(service, repeat),
	};
}

function collectUnreached(
	engine: Engine,
	services: ServiceIndex,
): { count: number; items: UnreachedEntry[] } {
	const { state, graph } = engine;
	const notStarted = [
		...pendingRuns(engine, services),
		...overdueTakeovers({ state, services }),
	];
	const entries = [
		...notStarted.map((run) => notStartedEntry(graph, run)),
		...state.trains.map((train) => runningEntry(engine, services, train)),
	]
		.filter((entry) => entry !== null)
		.filter(({ booked }) => booked < toSeconds(state.time))
		.sort((a, b) => a.booked - b.booked);
	return { count: entries.length, items: entries.slice(0, UNREACHED_LIMIT) };
}

function buildCounts(
	engine: Engine,
	trainsFinished: number,
	trainsRemoved: number,
): PlaytestCounts {
	const c = engine.state.counters;
	return {
		onTimeArrivals: c.onTimeArrivals,
		lateArrivals: c.lateArrivals,
		earlyArrivals: c.earlyArrivals,
		onTimeDeps: c.onTimeDeps,
		lateDeps: c.lateDeps,
		onTimeExits: c.onTimeExits,
		lateExits: c.lateExits,
		earlyExits: c.earlyExits,
		missedStops: c.missedStops,
		spads: c.spads,
		crashes: c.crashedTrains,
		derailments: c.derailments,
		trainsStarted: engine.state.nextTrainId - 1,
		trainsFinished,
		trainsRemoved,
	};
}

function allDone(engine: Engine): boolean {
	return (
		engine.state.trains.length === 0 &&
		engine.state.runs.every((run) => run.status === "done")
	);
}

export function createPlaytestRunner(
	map: Map_,
	timetable: Timetable,
	options: PlaytestOptions = {},
): PlaytestRunner {
	// why: clamping keeps window.startTime aligned with engine.state.time when a caller asks before timetable start.
	const startTime = Math.max(
		timetable.startTime,
		options.startTime ?? timetable.startTime,
	);
	const durationOption = options.durationMinutes ?? DEFAULT_DURATION_MINUTES;
	const { maxWallMs = DEFAULT_MAX_WALL_MS } = options;
	const seed = options.seed ?? DEFAULT_SEED;
	const disruptions = options.disruptions ?? "none";
	const now = options.now ?? Date.now;
	const isFull = durationOption === "full";

	const windowed = windowTimetable(timetable, startTime);
	const durationMinutes = isFull
		? estimateTimetableDurationMinutes(windowed, startTime)
		: Math.max(0, durationOption);
	const endTime = startTime + durationMinutes * 60;

	const lateEvents: LateEvent[] = [];
	const incidents: Incident[] = [];
	const engine = createEngine({
		map,
		timetable: windowed,
		seed,
		onEvent: (event) => {
			const late = lateEventOf(event);
			if (late) lateEvents.push(late);
			const incident = incidentOf(engine.graph, event);
			if (incident) incidents.push(incident);
		},
	});
	const services = indexServices(windowed);
	const signaller = new Signaller(engine);
	if (disruptions !== "none") {
		engine.handle({ type: "setDelayMode", mode: disruptions });
		engine.handle({ type: "setFailureMode", mode: disruptions });
	}
	engine.handle({ type: "setAllAutoRoutes" });
	engine.handle({ type: "run" });

	const { state } = engine;
	const wallStart = now();
	const emitProgress = (done = false): void => {
		if (!options.onProgress) return;
		const span = endTime - startTime;
		options.onProgress({
			currentTime: Math.min(endTime, toSeconds(state.time)),
			startTime,
			endTime,
			fraction:
				done || span <= 0
					? 1
					: Math.min(1, Math.max(0, (state.time - startTime) / span)),
			trainsRunning: state.trains.length,
			elapsedWallMs: Math.max(0, now() - wallStart),
		});
	};

	const activeWaits = new Map<number, ActiveWait>();
	const peakStuck = new Map<number, PeakStuck>();
	const finishedIds = new Set<number>();
	let truncated = false;
	let aborted = false;
	let finished = false;
	let stepsRun = 0;
	let finalReport: PlaytestReport | null = null;

	const canContinue = (): boolean =>
		state.time < endTime - 1e-6 && !(isFull && allDone(engine));

	const stepOnce = (): void => {
		signaller.work();
		// why: snapshot after signaller.work() so trains removed by the signaller do not count as finished.
		const beforeIds = state.trains
			.filter((train) => !isWrecked(train))
			.map((train) => train.id);

		engine.advance(1);

		const afterIds = new Set(state.trains.map((train) => train.id));
		for (const id of beforeIds) {
			if (!afterIds.has(id)) finishedIds.add(id);
		}
		for (const train of state.trains) {
			if (train.status === "finished") finishedIds.add(train.id);
		}

		updateStuckTracking(engine, activeWaits, peakStuck);

		stepsRun += 1;
		if (stepsRun % PROGRESS_EVERY_S === 0) emitProgress();
	};

	const step = (maxSteps = Number.POSITIVE_INFINITY): boolean => {
		if (finished) return false;
		const limit = Math.max(0, maxSteps);
		for (let i = 0; i < limit; i++) {
			if (!canContinue()) {
				finished = true;
				return false;
			}
			if (options.shouldAbort?.()) {
				aborted = true;
				finished = true;
				return false;
			}
			if (maxWallMs !== null && now() - wallStart >= maxWallMs) {
				truncated = true;
				finished = true;
				return false;
			}
			stepOnce();
		}
		if (!canContinue()) {
			finished = true;
			return false;
		}
		return true;
	};

	const finish = (): PlaytestReport => {
		if (finalReport !== null) return finalReport;
		finished = true;
		emitProgress(!truncated && !aborted);

		const reachedTime = toSeconds(state.time);
		const worstLate = [...lateEvents]
			.sort((a, b) => b.lateMins - a.lateMins || a.actual - b.actual)
			.slice(0, WORST_LATE_LIMIT);

		const stuckTrains: StuckTrain[] = [
			...peakStuck.values(),
			...collectPendingStuck(engine, services, reachedTime),
		]
			.sort(
				(a, b) => b.waitedS - a.waitedS || a.headcode.localeCompare(b.headcode),
			)
			.slice(0, STUCK_TRAIN_LIMIT)
			.map(({ waitedS: _waitedS, ...rest }) => rest);

		const topRefusals: RefusalSummary[] = [...signaller.refusals.entries()]
			.map(([command, count]) => ({ command, count }))
			.sort((a, b) => b.count - a.count || a.command.localeCompare(b.command))
			.slice(0, TOP_REFUSAL_LIMIT);

		finalReport = {
			window: {
				startTime,
				endTime,
				reachedTime,
				truncated,
				aborted,
			},
			score: performanceAt(engine.view()).score,
			incidents: { count: incidents.length, items: worstIncidents(incidents) },
			counts: buildCounts(
				engine,
				finishedIds.size,
				incidents.filter(({ kind }) => kind === "removed").length,
			),
			worstLate,
			stuckTrains,
			unreached: collectUnreached(engine, services),
			topRefusals,
			caveat: PLAYTEST_CAVEAT,
		};
		return finalReport;
	};

	const abort = (): PlaytestReport => {
		if (!finished && !aborted && !truncated) {
			aborted = true;
		}
		return finish();
	};

	return {
		get done() {
			return finished;
		},
		step,
		abort,
		finish,
	};
}

export function playtest(
	map: Map_,
	timetable: Timetable,
	options: PlaytestOptions = {},
): PlaytestReport {
	const runner = createPlaytestRunner(map, timetable, options);
	while (runner.step()) {}
	return runner.finish();
}
