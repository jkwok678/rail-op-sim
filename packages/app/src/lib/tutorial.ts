import type { Cell, SimView, ViewSeg } from "@rail-op-sim/shared";
import type { LessonCard } from "#/lib/lesson";
import { shortcutDisplay } from "#/lib/shortcuts";
import type { OperateState } from "#/store/operate-store";

/**
 * why: the step is worked out from the session each time, never counted, so a
 * user who acts early, late or in another order is always shown what is still
 * to do. The cells and names here are those of `scenarios/tutorial`.
 */

const SIGNAL_1 = 4;
const SIGNAL_2 = 12;
const EAST_LINK = 5;
/** why: the train's stop at Elmfield, in the service's list of actions. */
const STOP_INDEX = 1;

/** why: what a later view no longer shows, so it is noted as it happens. */
export interface TutorialProgress {
	introRead: boolean;
	passedSignal1: boolean;
	called: boolean;
	trainSeen: boolean;
	cancelled: boolean;
}

export const NOTHING_DONE: TutorialProgress = {
	introRead: false,
	passedSignal1: false,
	called: false,
	trainSeen: false,
	cancelled: false,
};

const cellsOf = (parts: readonly { segs: ViewSeg[] }[]): number[] =>
	parts.flatMap(({ segs }) => segs.map(({ gx }) => gx));

/**
 * why: a train frees its route a cell at a time as it runs onto it, so track
 * freed with no train on it was cancelled. The last cell of a route is dropped
 * ahead of the train, so one cell alone proves nothing.
 */
function cancelledBetween(before: SimView, after: SimView): boolean {
	const accounted = new Set([
		...cellsOf(after.routes),
		...cellsOf(before.trains),
		...cellsOf(after.trains),
	]);
	return cellsOf(before.routes).filter((gx) => !accounted.has(gx)).length > 1;
}

export const hasArrived = (view: SimView): boolean => {
	const { onTimeArrivals, lateArrivals, earlyArrivals } = view.counters;
	return onTimeArrivals + lateArrivals + earlyArrivals > 0;
};

/** why: no view means a fresh session, which starts the lesson over but need not be introduced again. */
export function noteProgress(
	progress: TutorialProgress,
	before: SimView | null,
	after: SimView | null,
): TutorialProgress {
	if (!after) return { ...NOTHING_DONE, introRead: progress.introRead };
	return {
		introRead:
			progress.introRead || after.run !== "prestart" || after.routes.length > 0,
		passedSignal1:
			progress.passedSignal1 ||
			cellsOf(after.trains).some((gx) => gx >= SIGNAL_1),
		called: hasArrived(after),
		trainSeen: progress.trainSeen || after.trains.length > 0,
		cancelled:
			progress.cancelled ||
			(before !== null && cancelledBetween(before, after)),
	};
}

export type TutorialSession = Pick<
	OperateState,
	"view" | "status" | "cancelArmed"
>;

/** why: a route the other way over the signal would not clear it. */
export const routeSetThrough = (
	view: SimView | null,
	{ at, exit }: { at: Cell; exit: number },
	to: Cell,
): boolean =>
	view?.routes.some(
		({ segs }) =>
			segs.some((s) => s.gx === at.gx && s.gy === at.gy && s.exit === exit) &&
			segs.some((s) => s.gx === to.gx && s.gy === to.gy),
	) ?? false;

export const routeSetEast = (
	view: SimView | null,
	signal: Cell,
	to: Cell,
): boolean => routeSetThrough(view, { at: signal, exit: EAST_LINK }, to);

const routeInSet = (view: SimView | null) =>
	routeSetEast(view, { gx: SIGNAL_1, gy: 0 }, { gx: SIGNAL_2 - 1, gy: 0 });

const trainGone = (progress: TutorialProgress, view: SimView | null) =>
	progress.trainSeen && view?.trains.length === 0;

interface Step {
	title: string;
	done: (progress: TutorialProgress, view: SimView | null) => boolean;
	text: (session: TutorialSession, progress: TutorialProgress) => string;
}

const key = shortcutDisplay;

/** why: while Cancel is on, a click on a signal cancels instead of setting a route. */
export const cancelOffFirst = (cancelArmed: boolean): string =>
	cancelArmed ? `Turn off Cancel (${key("routeCancel")}) first. ` : "";

function routeInText({ view, cancelArmed }: TutorialSession): string {
	const inTheWay = cellsOf(view?.routes ?? []).some(
		(gx) => gx >= SIGNAL_1 && gx < SIGNAL_2,
	);
	if (inTheWay) {
		return `That route does not go from Signal 1 to Signal 2. Turn on Cancel (${key("routeCancel")}), click where the route starts, then turn Cancel off and try again.`;
	}
	return `${cancelOffFirst(cancelArmed)}Click Signal 1 on the line, then Signal 2. This keeps the track between them for one train and clears Signal 1 to let it in.`;
}

function leaveText({ view, cancelArmed }: TutorialSession): string {
	const onItsWay =
		routeSetEast(view, { gx: SIGNAL_2, gy: 0 }, { gx: SIGNAL_2 + 1, gy: 0 }) ||
		cellsOf(view?.trains ?? []).some((gx) => gx >= SIGNAL_2);
	if (onItsWay) {
		return "The route is set. 1T01 leaves at 08:02, or as soon as it can if it is late, and goes out at East.";
	}
	return `${cancelOffFirst(cancelArmed)}Signal 2 is still red. Click Signal 2, then the end of the line at East. Actions due, in the panel, lists each train that will soon stop at a red signal.`;
}

function cancelText({ view, cancelArmed }: TutorialSession): string {
	const [start] = cellsOf(view?.routes ?? []);
	if (start === undefined) {
		return `${cancelOffFirst(cancelArmed)}No more trains are coming, so this is safe to try. Set the route from Signal 1 to Signal 2 again.`;
	}
	const at =
		start === SIGNAL_1
			? "Signal 1"
			: start === SIGNAL_2
				? "Signal 2"
				: "the start of the route";
	return cancelArmed
		? `Now click ${at}. The route goes, and the signal turns red.`
		: `Now take a route away: press Cancel (${key("routeCancel")}), then click ${at}.`;
}

const STEPS: readonly Step[] = [
	{
		title: "Welcome",
		done: (p) => p.introRead,
		text: () =>
			"You are the signaller. Trains come in at West, call at Elmfield and leave at East. A signal stays red, and trains stop at it, until you set a route from it.",
	},
	{
		title: "Set a route",
		done: (p, view) => p.passedSignal1 || routeInSet(view),
		text: routeInText,
	},
	{
		title: "Start the clock",
		done: (_, view) => view !== null && view.run !== "prestart",
		text: () =>
			`In the panel, press Faster (+) twice to run the clock at 4×. Then press Run. The keys are ${key("operateFaster")} and ${key("operateRunPause")}.`,
	},
	{
		title: "Watch the train call",
		done: (p) => p.called,
		text: () =>
			"1T01 comes in at West, passes Signal 1 and stops at Elmfield. The panel shows what it is doing and what it does next.",
	},
	{
		title: "Let the train leave",
		done: trainGone,
		text: leaveText,
	},
	{
		title: "Cancel a route",
		done: (p) => p.cancelled,
		text: cancelText,
	},
	{
		title: "That's it",
		done: () => false,
		text: ({ cancelArmed }) =>
			`You can now set and cancel routes and run trains. ${cancelArmed ? `Cancel is still on: press ${key("routeCancel")} to turn it off. ` : ""}Next, try building a railway of your own.`,
	},
];

export const TUTORIAL_STEPS = STEPS.length;

const trainHarmed = (view: SimView | null): boolean =>
	view?.trains.some(({ status }) =>
		["crashed", "derailed", "spad"].includes(status),
	) ?? false;

export function sessionProblem(
	{ view, status }: TutorialSession,
	missedStop: boolean,
	missedMessage: string,
): string | null {
	if (status === "error") return "The simulation stopped. Press Start again.";
	return trainHarmed(view) || missedStop ? missedMessage : null;
}

export function operateProblem(
	session: TutorialSession,
	{
		called,
		trainSeen,
		stopIndex,
		missedMessage,
	}: {
		called: boolean;
		trainSeen: boolean;
		stopIndex: number;
		missedMessage: string;
	},
): string | null {
	const { view } = session;
	const gone = trainSeen && view?.trains.length === 0;
	const missedStop =
		!called &&
		(gone || (view?.trains.some((t) => t.timetableIndex > stopIndex) ?? false));
	return sessionProblem(session, missedStop, missedMessage);
}

export function operateHints(view: SimView | null): string {
	const locked = view?.lockedRoutes.length
		? " The track you cancelled stays locked for two minutes. Wait until it is free to set a route over it."
		: "";
	const paused =
		view?.run === "paused" ? " The clock is paused: press Run to go on." : "";
	return locked + paused;
}

export function tutorialCard(
	progress: TutorialProgress,
	session: TutorialSession,
): Omit<LessonCard, "canNext" | "canRestart"> {
	const { view } = session;
	const index = STEPS.findIndex(({ done }) => !done(progress, view));
	const step = STEPS[index];
	if (!step) throw new Error("The last tutorial step is never done.");
	const wrong = operateProblem(session, {
		called: progress.called,
		trainSeen: progress.trainSeen,
		stopIndex: STOP_INDEX,
		missedMessage:
			"1T01 can no longer finish its journey as booked. Press Start again to have another go.",
	});
	return {
		step: index + 1,
		title: step.title,
		text: wrong ?? step.text(session, progress) + operateHints(view),
		stuck: wrong !== null,
	};
}
