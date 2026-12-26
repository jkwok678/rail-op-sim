import { changeCheck } from "../util/change-check";
import { actionsDue } from "./actionsDue";
import { callingOnMatches } from "./callingOn";
import {
	availableFollowOnService,
	canRestoreTimetable,
	trainJustAhead,
} from "./control";
import { wholeMinutes } from "./delays";
import { failureKind, hasFailed, repairBand } from "./failures";
import { nodeOf, type RailGraph, type Seg } from "./graph";
import { scoringBasis } from "./lateness";
import {
	hasArrived,
	nextActionText,
	nextEntrants,
	nextExitArrivals,
	type RunnerContext,
	upcomingTrains,
} from "./timetable";
import { trainSpans } from "./trains";
import type {
	MaxLateness,
	SimView,
	SimViewChanges,
	Train,
	ViewSeg,
} from "./types";

function toViewSeg(graph: RailGraph, seg: Seg, from = 0, to = 1): ViewSeg {
	const { gx, gy } = nodeOf(graph, seg.node).cell;
	return { gx, gy, entry: seg.entry, exit: seg.exit, from, to };
}

/** why: the headcode already counts the repeat, so only what comes before it is missing. */
function longServiceRef(t: Train): string | null {
	const prefix = t.working.ref.slice(0, -4);
	return prefix ? prefix + t.headcode : null;
}

const canLookToJoin = (t: Train): boolean =>
	t.speed <= 0 && t.control.mode === "signaller";

function buildTrain(
	ctx: RunnerContext,
	t: Train,
	callingOnAllowed: boolean,
): SimView["trains"][number] {
	const { graph } = ctx;
	const longRef = longServiceRef(t);
	const randomDelayMins = wholeMinutes(t.delayS);
	return {
		id: t.id,
		headcode: t.headcode,
		...(longRef !== null && { longServiceRef: longRef }),
		description: t.description,
		status: t.status,
		wait: t.wait,
		speedKmh: t.speed * 3.6,
		segs: trainSpans(graph, t).map((span) =>
			toViewSeg(graph, span.seg, span.from, span.to),
		),
		next: nextActionText(ctx, t),
		timetableIndex: t.working.index,
		arrived: hasArrived(ctx, t),
		workingDone: t.working.done,
		signallerControl: t.control.mode === "signaller",
		signallerMode:
			t.control.mode === "signaller" ? t.control.order.kind : "stop",
		canRestoreTimetable: canRestoreTimetable(graph, t).ok,
		followOnServiceRef: availableFollowOnService(ctx, t)?.nextRef ?? null,
		reminder: t.reminder,
		callingOnAllowed,
		...(randomDelayMins > 0 && { randomDelayMins }),
		failed: t.failed,
		...(canLookToJoin(t) &&
			trainJustAhead(ctx, t) && { trainAhead: true as const }),
	};
}

function buildSignals({ graph, state }: RunnerContext): SimView["signals"] {
	return graph.nodes
		.filter((n) => n.signalExit !== null)
		.map((n) => ({
			...n.cell,
			subtype: n.subtype,
			aspect: state.aspects[n.id] ?? 0,
			aspects: n.signalAspects,
			callingOn: state.callingOnSignals.includes(n.id),
			failed: hasFailed(state, n.id),
		}));
}

function buildPoints({ graph, state }: RunnerContext): SimView["points"] {
	return graph.nodes
		.filter((n) => n.kind === "switch")
		.flatMap((n) => {
			const rail = n.rails[state.lies[n.id] ?? 0];
			return rail
				? [{ ...n.cell, subtype: n.subtype, a: rail.a, b: rail.b }]
				: [];
		});
}

function buildLevelCrossings({
	graph,
	state,
}: RunnerContext): SimView["levelCrossings"] {
	return graph.crossings.map((lc, i) => {
		const members = lc.nodes.map((id) => nodeOf(graph, id));
		const crossing = state.crossings[i];
		return {
			subtype: members[0]?.subtype ?? "",
			cells: members.map((n) => ({ ...n.cell })),
			barriers: crossing?.barriers ?? "up",
			manual: crossing?.manual ?? false,
			// why: the warning is only worked out while the barriers are down, so it outlives them.
			forgotten: crossing?.barriers === "down" && crossing.warned,
		};
	});
}

function buildRoutes({ graph, state }: RunnerContext): SimView["routes"] {
	return state.routes.map((r) => ({
		id: r.id,
		kind: r.kind,
		segs: r.segs.map((seg) => toViewSeg(graph, seg)),
	}));
}

function buildLockedRoutes({
	graph,
	state,
}: RunnerContext): SimView["lockedRoutes"] {
	return state.lockedRoutes.map(({ route, releaseAt }) => ({
		id: route.id,
		segs: route.segs.map((seg) => toViewSeg(graph, seg)),
		releaseAt,
	}));
}

function buildPendingRoute({
	graph,
	state,
}: RunnerContext): SimView["pendingRoute"] {
	return state.pending
		? {
				kind: state.pending.route.kind,
				segs: state.pending.route.segs.map((seg) => toViewSeg(graph, seg)),
			}
		: null;
}

function buildDisruptions({ state }: RunnerContext): SimView["disruptions"] {
	return {
		delays: state.delayMode,
		trainFailureHours: state.trainFailureHours,
		failures: state.failureMode,
	};
}

function buildFailures({ graph, state }: RunnerContext): SimView["failures"] {
	return state.failures.flatMap((failure) => {
		const node = nodeOf(graph, failure.node);
		const kind = failureKind(node);
		return kind
			? [{ ...node.cell, kind, repair: repairBand(failure, state.time) }]
			: [];
	});
}

function buildMoving(ctx: RunnerContext) {
	const { graph, state, services } = ctx;
	const callable = callingOnMatches(graph, state, services);
	return {
		time: state.time,
		run: state.run,
		speed: state.speed,
		message: state.messages[0] ?? null,
		trains: state.trains.map((t) => buildTrain(ctx, t, callable.has(t))),
		counters: { ...state.counters },
	};
}

export function buildView(
	ctx: RunnerContext,
	maxLateness: () => MaxLateness,
): SimView {
	const entrants = nextEntrants(ctx);
	return {
		...buildMoving(ctx),
		signals: buildSignals(ctx),
		points: buildPoints(ctx),
		levelCrossings: buildLevelCrossings(ctx),
		routes: buildRoutes(ctx),
		lockedRoutes: buildLockedRoutes(ctx),
		pendingRoute: buildPendingRoute(ctx),
		arrivals: nextExitArrivals(ctx, entrants),
		upcoming: upcomingTrains(ctx),
		actionsDue: actionsDue(ctx, entrants),
		scoring: scoringBasis(ctx, maxLateness()),
		disruptions: buildDisruptions(ctx),
		failures: buildFailures(ctx),
	};
}

/** why: compares the few values each section is built from, which is much cheaper than building it to compare. */
export function trackViewChanges(
	ctx: RunnerContext,
	maxLateness: () => MaxLateness,
): () => SimViewChanges {
	const signalsChanged = changeCheck();
	const pointsChanged = changeCheck();
	const crossingsChanged = changeCheck();
	const routesChanged = changeCheck();
	const lockedRoutesChanged = changeCheck();
	const pendingRouteChanged = changeCheck();
	const arrivalsChanged = changeCheck();
	const upcomingChanged = changeCheck();
	const actionsDueChanged = changeCheck();
	const scoringChanged = changeCheck();
	const disruptionsChanged = changeCheck();
	const failuresChanged = changeCheck();

	const drain = (): SimViewChanges => {
		const { state } = ctx;
		const entrants = nextEntrants(ctx);
		const arrivals = nextExitArrivals(ctx, entrants);
		const due = actionsDue(ctx, entrants);
		const scoring = scoringBasis(ctx, maxLateness());
		const disruptions = buildDisruptions(ctx);
		const failures = buildFailures(ctx);
		// why: a run never goes back to pending, so the count alone says whether the list has changed.
		let pendingRuns = 0;
		for (const run of state.runs) {
			if (run.status === "pending") pendingRuns++;
		}
		return {
			...buildMoving(ctx),
			// why: a signal can fail while it is red, which moves no aspect.
			...(signalsChanged([
				...state.aspects,
				...state.callingOnSignals,
				...state.failures,
			]) && {
				signals: buildSignals(ctx),
			}),
			...(pointsChanged([...state.lies]) && { points: buildPoints(ctx) }),
			...(crossingsChanged(
				state.crossings.flatMap((c) => [c.barriers, c.manual, c.warned]),
			) && {
				levelCrossings: buildLevelCrossings(ctx),
			}),
			// why: a route loses segments from its rear as a train clears them, and from either end or the middle when cut, so its length alone does not say which are left. Its ends do.
			...(routesChanged(
				state.routes.flatMap((r) => [
					r.id,
					r.segs.length,
					r.segs[0],
					r.segs.at(-1),
				]),
			) && {
				routes: buildRoutes(ctx),
			}),
			// why: a lock only ever loses segments from its rear, as a train runs onto it, so its length says which are left.
			...(lockedRoutesChanged(
				state.lockedRoutes.flatMap((l) => [
					l.route.id,
					l.releaseAt,
					l.route.segs.length,
				]),
			) && { lockedRoutes: buildLockedRoutes(ctx) }),
			...(pendingRouteChanged([state.pending?.route]) && {
				pendingRoute: buildPendingRoute(ctx),
			}),
			...(arrivalsChanged(arrivals.flatMap((a) => Object.values(a))) && {
				arrivals,
			}),
			...(upcomingChanged([pendingRuns]) && {
				upcoming: upcomingTrains(ctx),
			}),
			...(actionsDueChanged(
				due.flatMap((a) => [
					a.headcode,
					a.due,
					a.delayed,
					...Object.values(a.where),
				]),
			) && { actionsDue: due }),
			...(scoringChanged([
				scoring.unreached.count,
				scoring.unreached.bookedSum,
				scoring.maxLateness.mins,
				scoring.maxLateness.line,
				...scoring.crossingsDownSince,
			]) && { scoring }),
			...(disruptionsChanged(Object.values(disruptions)) && { disruptions }),
			...(failuresChanged(failures.flatMap((f) => Object.values(f))) && {
				failures,
			}),
		};
	};
	drain();
	return drain;
}

/** why: a section that was not sent keeps its identity, so a reader can skip it with `===`. */
export function applyViewChanges(
	view: SimView,
	changes: SimViewChanges,
): SimView {
	return { ...view, ...changes };
}
