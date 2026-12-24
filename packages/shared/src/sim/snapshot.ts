import { z } from "zod";
import { DISRUPTION_LEVELS } from "./disruptions";
import { failureKind } from "./failures";
import type { RailGraph } from "./graph";
import { type RandomState, seedRandom } from "./random";
import type {
	Counters,
	CrossingState,
	Departure,
	Failure,
	LockedRoute,
	LogLine,
	MaxLateness,
	PendingRoute,
	Route,
	ServiceRun,
	SimMessage,
	SimState,
	Train,
	TrainControl,
	TrainWorking,
	WorkingRef,
} from "./types";

/**
 * why: a session saved mid-run must come back exactly, so the snapshot is the
 * engine's own state plus the log already shown. It is checked on the way in,
 * because it is read back from storage that an older build may have written.
 */
export interface EngineSnapshot {
	state: SimState;
	log: LogLine[];
	/** why: the log is cut, so the greatest lateness of the lines left out is kept here. */
	maxLateness: MaxLateness;
	/** why: true once lines have been cut from the front of the log, so a file made from it can say the start is missing. */
	logCut: boolean;
}

/** why: matches the operate panel's own limit, so a long session does not grow every save. */
export const SNAPSHOT_LOG_LIMIT = 2000;

export class InvalidSnapshotError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "InvalidSnapshotError";
	}
}

const int = z.number().int();
const time = z.number();
const nodeId = int.nonnegative();

const seg = z.object({ node: nodeId, entry: int, exit: int });

const route = z.object({
	id: z.string(),
	kind: z.enum(["auto", "preferred", "unrestricted"]),
	segs: z.array(seg),
}) satisfies z.ZodType<Route>;

const pendingRoute = z.object({
	route,
	commitAt: time,
	lies: z.array(z.tuple([nodeId, int])),
}) satisfies z.ZodType<PendingRoute>;

const departure = z.object({
	exit: nodeId,
	clearsAt: z.tuple([time, time, time]),
}) satisfies z.ZodType<Departure>;

const lockedRoute = z.object({
	route,
	releaseAt: time,
	// why: sessions saved before the rest of a part-locked route was held do not say what it was cut from.
	partOf: z.string().nullable().default(null),
}) satisfies z.ZodType<LockedRoute>;

const crossing = z.object({
	barriers: z.enum(["up", "lowering", "down", "raising"]),
	changeAt: time,
	downSince: time,
	trainSeen: z.boolean(),
	// why: sessions saved before hand-lowered crossings have none, so every crossing is automatic.
	manual: z.boolean().default(false),
	warned: z.boolean().default(false),
}) satisfies z.ZodType<CrossingState>;

const signallerOrder = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("stop") }),
	z.object({ kind: z.literal("move") }),
	z.object({ kind: z.literal("step"), remainingM: z.number() }),
]);

const control = z.discriminatedUnion("mode", [
	z.object({ mode: z.literal("timetable") }),
	z.object({
		mode: z.literal("signaller"),
		order: signallerOrder,
		restoreLocation: z.string().nullable(),
		allowedRedSignalNode: nodeId.nullable(),
	}),
]) satisfies z.ZodType<TrainControl>;

const working = z.object({
	ref: z.string(),
	repeat: int,
	index: int,
	at: z.string().nullable(),
	arrivedAt: time.nullable(),
	lastActionAt: time,
	releaseAt: time.nullable(),
	extraDwell: z.number(),
	heldReported: z.boolean(),
	done: z.boolean(),
}) satisfies z.ZodType<TrainWorking>;

const train = z.object({
	id: int,
	headcode: z.string(),
	description: z.string(),
	massKg: z.number(),
	powerW: z.number(),
	// why: sessions saved before trains could fail have none that did.
	failed: z.boolean().default(false),
	joinRefused: z.boolean().default(false),
	brakeRate: z.number(),
	maxSpeed: z.number(),
	signallerMaxSpeed: z.number().nullable(),
	lengthM: z.number(),
	segs: z.array(seg),
	frontM: z.number(),
	speed: z.number(),
	status: z.enum([
		"running",
		"dwelling",
		"waiting",
		"spad",
		"crashed",
		"derailed",
		"finished",
	]),
	wait: z
		.enum([
			"signal",
			"train",
			"buffers",
			"points",
			"station",
			"signaller",
			"power",
		])
		.nullable()
		// why: trains used to stop short of points lying against them. They run on now, so one saved there waits for nothing.
		.transform((wait) => (wait === "points" ? null : wait)),
	control,
	reminder: z.string().nullable(),
	// why: sessions saved before reminders on actions have none.
	actionReminders: z
		.array(z.object({ ref: z.string(), index: int, departure: z.boolean() }))
		.default([]),
	callingOnAllowed: z.boolean(),
	callingOn: z.boolean(),
	allowedCallOnNode: nodeId.nullable(),
	// why: sessions saved before random delays have none.
	delayS: z.number().default(0),
	working,
}) satisfies z.ZodType<Train>;

const serviceRun = z.object({
	ref: z.string(),
	repeat: int,
	status: z.enum(["pending", "running", "done"]),
	blockedReported: z.boolean(),
	trainId: int.nullable(),
}) satisfies z.ZodType<ServiceRun>;

const workingRef = z.object({
	ref: z.string(),
	repeat: int,
}) satisfies z.ZodType<WorkingRef>;

const count = z.number();
const counters = z.object({
	onTimeArrivals: count,
	lateArrivals: count,
	earlyArrivals: count,
	totLateArrMins: count,
	totEarlyArrMins: count,
	onTimePasses: count,
	latePasses: count,
	earlyPasses: count,
	totLatePassMins: count,
	totEarlyPassMins: count,
	onTimeDeps: count,
	lateDeps: count,
	totLateDepMins: count,
	onTimeExits: count,
	lateExits: count,
	earlyExits: count,
	totLateExitMins: count,
	totEarlyExitMins: count,
	missedStops: count,
	otherMissedEvents: count,
	// why: sessions saved before skipped events were counted have none.
	skippedEvents: count.default(0),
	unexpectedExits: count,
	incorrectExits: count,
	spads: count,
	// why: sessions saved before SPAD risks were counted have none.
	spadRisks: count.default(0),
	// why: sessions saved before trains could derail have none.
	derailments: count.default(0),
	crashedTrains: count,
	excessLcDownMins: count,
	// why: sessions saved before random delays have none.
	randomDelayMins: count.default(0),
	// why: sessions saved before trains could fail have none that did.
	trainFailures: count.default(0),
}) satisfies z.ZodType<Counters>;

const word = int.nonnegative();
const random = z.tuple([
	word,
	word,
	word,
	word,
]) satisfies z.ZodType<RandomState>;

const simMessage = z.object({
	id: int,
	text: z.string(),
}) satisfies z.ZodType<SimMessage>;

const failure = z.object({
	node: nodeId,
	failedAt: time,
	repairAt: time,
}) satisfies z.ZodType<Failure>;

const simState = z.object({
	time,
	// why: sessions saved before the carry was kept have none, and lose at most one partial step.
	carry: z.number().default(0),
	run: z.enum(["prestart", "running", "paused"]),
	speed: z.number(),
	lies: z.array(int),
	aspects: z.array(int),
	callingOnSignals: z.array(nodeId),
	crossings: z.array(crossing),
	routes: z.array(route),
	pending: pendingRoute.nullable(),
	// why: sessions saved before approach locking have no locked routes.
	lockedRoutes: z.array(lockedRoute).default([]),
	// why: sessions saved before departures were kept have none, so their signals clear at once.
	departures: z.array(departure).default([]),
	nextRouteId: int,
	trains: z.array(train),
	nextTrainId: int,
	runs: z.array(serviceRun),
	// why: sessions saved before takeovers were kept do not say which services started, so none are counted as not started.
	takenOver: z.array(workingRef).nullable().default(null),
	counters,
	// why: sessions saved before random events have no generator, so they all start from the same one.
	random: random.default(() => seedRandom(0)),
	// why: sessions saved before messages stopped the clock have none waiting.
	messages: z.array(simMessage).default([]),
	nextMessageId: int.default(1),
	// why: sessions saved before random delays play on without them.
	delayMode: z.enum(DISRUPTION_LEVELS).default("none"),
	lastDelayAt: time.nullable().default(null),
	// why: sessions saved before trains could fail go on without failures.
	trainFailureHours: int.nonnegative().default(0),
	// why: sessions saved before anything could fail have failures off and none waiting for repair.
	failureMode: z.enum(DISRUPTION_LEVELS).default("none"),
	failures: z.array(failure).default([]),
	// why: sessions saved before speed restrictions were never checked, so the first check is due at once.
	trackCheckedAt: time.default(0),
}) satisfies z.ZodType<SimState>;

const logLine = z.object({
	time,
	level: z.enum(["info", "warning", "error"]),
	text: z.string(),
	// why: sessions saved before warnings reached the screen have no such field.
	screen: z.string().optional(),
}) satisfies z.ZodType<LogLine>;

const maxLateness = z.object({
	mins: z.number(),
	line: z.string().nullable(),
}) satisfies z.ZodType<MaxLateness>;

const engineSnapshot = z
	.object({
		state: simState,
		log: z.array(logLine),
		// why: sessions saved before this was kept work it out from the lines they have.
		maxLateness: maxLateness.default({ mins: 0, line: null }),
		logCut: z.boolean().optional(),
	})
	// why: a session saved before this was kept holding a full log may have lost lines already, so one at the limit is taken as cut.
	.transform((saved) => ({
		...saved,
		logCut: saved.logCut ?? saved.log.length >= SNAPSHOT_LOG_LIMIT,
	})) satisfies z.ZodType<EngineSnapshot>;

export function parseEngineSnapshot(input: unknown): EngineSnapshot {
	const result = engineSnapshot.safeParse(input);
	if (result.success) return result.data;
	throw new InvalidSnapshotError(
		`The saved session is not usable. ${z.prettifyError(result.error)}`,
	);
}

/**
 * why: node ids are positions in the graph built from the railway, so a
 * snapshot taken on another railway would point at the wrong track. This is
 * the cheap structural check; a node id past the end is refused too.
 */
export function checkSnapshotFits(
	graph: RailGraph,
	{ state }: EngineSnapshot,
): void {
	const nodes = graph.nodes.length;
	const fits =
		state.lies.length === nodes &&
		state.aspects.length === nodes &&
		state.crossings.length === graph.crossings.length &&
		segsOf(state).every((s) => s.node < nodes) &&
		state.departures.every((d) => d.exit < nodes) &&
		state.failures.every(({ node: id }) => {
			const node = graph.nodes[id];
			return node !== undefined && failureKind(node) !== null;
		});
	if (!fits) {
		throw new InvalidSnapshotError(
			"The saved session belongs to a different railway.",
		);
	}
}

function segsOf(state: SimState) {
	return [
		...state.routes.flatMap((r) => r.segs),
		...(state.pending?.route.segs ?? []),
		...state.lockedRoutes.flatMap((l) => l.route.segs),
		...state.trains.flatMap((t) => t.segs),
	];
}

/** why: a copy, so the saved snapshot cannot change under the engine that was built from it. */
export function takeSnapshot(
	state: SimState,
	log: LogLine[],
	maxLateness: MaxLateness,
	logCutBefore: boolean,
): EngineSnapshot {
	return {
		state: structuredClone(state),
		log: log.slice(-SNAPSHOT_LOG_LIMIT),
		maxLateness,
		logCut: logCutBefore || log.length > SNAPSHOT_LOG_LIMIT,
	};
}
