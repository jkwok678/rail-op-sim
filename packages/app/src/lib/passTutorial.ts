import type { Cell, SimView, TrainView, ViewSeg } from "@rail-op-sim/shared";
import type { LessonCard } from "#/lib/lesson";
import { shortcutDisplay } from "#/lib/shortcuts";
import {
	cancelOffFirst,
	operateHints,
	routeSetThrough,
	sessionProblem,
	type TutorialSession,
} from "#/lib/tutorial";
import type { OperateState } from "#/store/operate-store";

/**
 * why: worked out from the session each time, like the other tutorials. The
 * cells and names here are those of `scenarios/passing-loop`.
 */

const EAST_LINK = 5;
const WEST_LINK = 3;
const WEST_POINTS = 7;
const EAST_POINTS = 17;
/** why: both trains call once, as the second action of their service. */
const STOP_INDEX = 1;

interface Move {
	signal: string;
	at: Cell;
	/** why: the link a route leaves the signal by, so one the other way does not count. */
	exit: number;
	/** why: the last cell before the far end, as a route may stop short of the signal it runs to. */
	reaches: Cell;
	end: string;
}

interface Journey {
	headcode: string;
	into: Move;
	out: Move;
	/** why: how far along its own way a cell is, so one comparison serves both directions. */
	along: (gx: number) => number;
}

const EASTBOUND: Journey = {
	headcode: "1T01",
	into: {
		signal: "Signal 1",
		at: { gx: 4, gy: 0 },
		exit: EAST_LINK,
		reaches: { gx: 13, gy: 1 },
		end: "Signal 2",
	},
	out: {
		signal: "Signal 2",
		at: { gx: 14, gy: 1 },
		exit: EAST_LINK,
		reaches: { gx: 23, gy: 0 },
		end: "the end of the line at East",
	},
	along: (gx) => gx,
};

const WESTBOUND: Journey = {
	headcode: "1T02",
	into: {
		signal: "Signal 3",
		at: { gx: 20, gy: 0 },
		exit: WEST_LINK,
		reaches: { gx: 10, gy: 0 },
		end: "Signal 4",
	},
	out: {
		signal: "Signal 4",
		at: { gx: 9, gy: 0 },
		exit: WEST_LINK,
		reaches: { gx: 1, gy: 0 },
		end: "the end of the line at West",
	},
	along: (gx) => -gx,
};

const JOURNEYS = [EASTBOUND, WESTBOUND] as const;

/** why: signal names, for the ones a train has already run past, whose route is gone by then. */
export interface PassProgress {
	introRead: boolean;
	passed: readonly string[];
	seen: readonly string[];
}

export const NO_TRAINS_PASSED: PassProgress = {
	introRead: false,
	passed: [],
	seen: [],
};

export type PassSession = TutorialSession & Pick<OperateState, "showSummary">;

const trainOf = (view: SimView | null, { headcode }: Journey) =>
	view?.trains.find((train) => train.headcode === headcode);

const hasPassed = ({ along }: Journey, { at }: Move, train: TrainView) =>
	train.segs.some(({ gx }) => along(gx) >= along(at.gx));

const joined = (list: readonly string[], more: readonly string[]) => [
	...new Set([...list, ...more]),
];

/** why: no view means a fresh session, which starts the lesson over but need not be introduced again. */
export function notePass(
	{ introRead, passed, seen }: PassProgress,
	_before: SimView | null,
	after: SimView | null,
): PassProgress {
	if (!after) return { ...NO_TRAINS_PASSED, introRead };
	const nowPassed = JOURNEYS.flatMap((journey) => {
		const train = trainOf(after, journey);
		return train
			? [journey.into, journey.out]
					.filter((move) => hasPassed(journey, move, train))
					.map(({ signal }) => signal)
			: [];
	});
	return {
		introRead: introRead || after.run !== "prestart" || after.routes.length > 0,
		passed: joined(passed, nowPassed),
		seen: joined(
			seen,
			after.trains.map(({ headcode }) => headcode),
		),
	};
}

const isReady = (
	{ signal, at, exit, reaches }: Move,
	{ passed }: PassProgress,
	view: SimView | null,
) => passed.includes(signal) || routeSetThrough(view, { at, exit }, reaches);

const arrivals = (view: SimView | null): number => {
	if (!view) return 0;
	const { onTimeArrivals, lateArrivals, earlyArrivals } = view.counters;
	return onTimeArrivals + lateArrivals + earlyArrivals;
};

const bothCalled = (view: SimView | null) => arrivals(view) >= JOURNEYS.length;

/** why: a train past its stop, or gone, must have been counted as arriving there. */
function missedStop({ seen }: PassProgress, view: SimView | null): boolean {
	if (!view) return false;
	const present = new Set(view.trains.map(({ headcode }) => headcode));
	const past = view.trains.filter((t) => t.timetableIndex > STOP_INDEX).length;
	const gone = seen.filter((headcode) => !present.has(headcode)).length;
	return past + gone > arrivals(view);
}

const key = shortcutDisplay;

const cancelAdvice = `Turn on Cancel (${key("routeCancel")}), right-click where the route starts, then turn Cancel off and try again.`;

/** why: while the clock runs a route takes a few seconds to set, and the engine refuses another until then. */
const BEING_SET =
	"The route is being set. Wait a moment: the next one can be set when this one is ready.";

const routeSegs = (view: SimView | null): ViewSeg[] =>
	view?.routes.flatMap(({ segs }) => segs) ?? [];

/** why: until both trains are in the station, a route out of it leads into the other one's path. */
const leadsOut = (view: SimView | null): boolean =>
	routeSegs(view).some(
		({ gx, exit }) =>
			(gx > EAST_POINTS && exit === EAST_LINK) ||
			(gx < WEST_POINTS && exit === WEST_LINK),
	);

function routeInText(
	{ headcode, into }: Journey,
	aside: string,
	{ view, cancelArmed }: PassSession,
): string {
	if (view?.pendingRoute) return BEING_SET;
	if (leadsOut(view)) {
		return `A route leads out of the station, but the other train is coming the other way. ${cancelAdvice}`;
	}
	const startsHere = routeSegs(view).some(
		({ gx, gy, exit }) =>
			gx === into.at.gx && gy === into.at.gy && exit === into.exit,
	);
	if (startsHere) {
		return `That route does not go from ${into.signal} to ${into.end}. ${cancelAdvice}`;
	}
	return `${cancelOffFirst(cancelArmed)}Click ${into.signal}, then ${into.end}, to bring ${headcode} into Oakley. ${aside}`;
}

function sendOnText(progress: PassProgress, session: PassSession): string {
	const { view, cancelArmed } = session;
	if (view?.pendingRoute) return BEING_SET;
	const next = JOURNEYS.find(({ out }) => !isReady(out, progress, view));
	if (!next) {
		return "Both routes are set. The trains leave at 08:03, or as soon as they can if they are late.";
	}
	const { headcode, out } = next;
	return `${cancelOffFirst(cancelArmed)}Both trains are in, so the single line is free. Click ${out.signal}, then ${out.end}, to let ${headcode} go.`;
}

interface Step {
	title: string;
	done: (progress: PassProgress, session: PassSession) => boolean;
	text: (progress: PassProgress, session: PassSession) => string;
}

const STEPS: readonly Step[] = [
	{
		title: "Two trains, one line",
		done: (p) => p.introRead,
		text: () =>
			"1T01 comes from West and 1T02 from East, on a single line. They can only pass at Oakley, where the line has two tracks. Your job is to bring both in before you let either out.",
	},
	{
		title: "Bring in the first train",
		done: (p, { view }) => isReady(EASTBOUND.into, p, view),
		text: (_, session) =>
			routeInText(
				EASTBOUND,
				"Watch the points: they move to the upper track by themselves.",
				session,
			),
	},
	{
		title: "Bring in the second train",
		done: (p, { view }) => isReady(WESTBOUND.into, p, view),
		text: (_, session) =>
			routeInText(
				WESTBOUND,
				"It uses the lower track, so the two routes never touch.",
				session,
			),
	},
	{
		title: "Start the clock",
		done: (_, { view }) => view !== null && view.run !== "prestart",
		text: () =>
			`Press Faster (${key("operateFaster")}) twice for 4× speed, then press Run (${key("operateRunPause")}).`,
	},
	{
		title: "Watch them arrive",
		done: (_, { view }) => bothCalled(view),
		text: () =>
			"Both trains are on their way into Oakley. Behind each one the track goes free again, ready for another route.",
	},
	{
		title: "Send both trains on",
		done: ({ seen }, { view }) =>
			seen.length > 0 && bothCalled(view) && view?.trains.length === 0,
		text: sendOnText,
	},
	{
		title: "See how you did",
		done: (_, { showSummary }) => showSummary,
		text: () =>
			"In the panel, press Show next to Performance summary. It gives your score, and how many trains were on time.",
	},
	{
		title: "That's it",
		done: () => false,
		text: () =>
			"You passed two trains on a single line. Next, learn how to take control of a train when its timetable is not enough.",
	},
];

export const PASS_STEPS = STEPS.length;

export function passCard(
	progress: PassProgress,
	session: PassSession,
): Omit<LessonCard, "canNext" | "canRestart"> {
	const index = STEPS.findIndex(({ done }) => !done(progress, session));
	const step = STEPS[index];
	if (!step) throw new Error("The last tutorial step is never done.");
	const wrong = sessionProblem(
		session,
		missedStop(progress, session.view),
		"The trains can no longer finish their journeys as booked. Press Start again to have another go.",
	);
	return {
		step: index + 1,
		title: step.title,
		text: wrong ?? step.text(progress, session) + operateHints(session.view),
		stuck: wrong !== null,
	};
}
