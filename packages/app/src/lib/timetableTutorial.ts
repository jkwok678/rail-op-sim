import {
	type ActionOf,
	type Cell,
	formatSimTime,
	type Service,
	type ServiceRef,
	type SimView,
	type Timetable,
	type TimetableIssue,
} from "@rail-op-sim/shared";
import type { LessonCard } from "#/lib/lesson";
import type { PracticeRailway } from "#/lib/practiceLine";
import { shortcutDisplay } from "#/lib/shortcuts";
import {
	cancelOffFirst,
	hasArrived,
	operateHints,
	operateProblem,
	routeSetEast,
	type TutorialSession,
} from "#/lib/tutorial";
import type { AppMode } from "#/store/mode-store";
import type { PendingCellPick } from "#/store/timetable-store";

/**
 * why: like the first two tutorials, the step is derived from the live stores
 * on every change, so editing out of order, choosing different times or going
 * back from Operate to Timetable all land on what is left to do.
 */

const SUGGESTED_START = 6 * 3600;
/** why: a longer gap leaves the user watching an empty map for minutes even at top speed. */
const MAX_WAIT_S = 10 * 60;

export interface TimetableRunProgress {
	passedSignal1: boolean;
	passedSignal2: boolean;
	called: boolean;
	trainSeen: boolean;
}

export const NOTHING_RUN: TimetableRunProgress = {
	passedSignal1: false,
	passedSignal2: false,
	called: false,
	trainSeen: false,
};

export interface TimetableSession {
	railway: PracticeRailway;
	mode: AppMode;
	timetable: Timetable;
	issues: TimetableIssue[];
	selectedServiceRef: ServiceRef | null;
	selectedActionIndex: number | null;
	pendingCellPick: PendingCellPick | null;
	operate: TutorialSession;
	progress: TimetableRunProgress;
}

interface Step {
	title: string;
	done: (session: TimetableSession) => boolean;
	text: (session: TimetableSession) => string;
}

const key = shortcutDisplay;

const sameCell = (a: Cell, b: Cell): boolean => a.gx === b.gx && a.gy === b.gy;

const activeService = ({
	timetable,
	selectedServiceRef,
}: TimetableSession): Service | undefined =>
	timetable.services.find((s) => s.ref === selectedServiceRef) ??
	timetable.services[0];

const findStart = (
	service: Service | undefined,
): { action: ActionOf<"startNew">; index: number } | null => {
	for (const [index, action] of (service?.actions ?? []).entries()) {
		if (action.kind === "startNew") return { action, index };
	}
	return null;
};

const findStop = (
	service: Service | undefined,
): { action: ActionOf<"stop">; index: number } | null => {
	for (const [index, action] of (service?.actions ?? []).entries()) {
		if (action.kind === "stop") return { action, index };
	}
	return null;
};

const findExit = (
	service: Service | undefined,
): { action: ActionOf<"finishExit">; index: number } | null => {
	for (const [index, action] of (service?.actions ?? []).entries()) {
		if (action.kind === "finishExit") return { action, index };
	}
	return null;
};

const startsSoon = (
	timetable: Timetable,
	start: ActionOf<"startNew">,
): boolean => {
	const wait = start.time - timetable.startTime;
	return wait >= 0 && wait <= MAX_WAIT_S;
};

const firstError = (issues: TimetableIssue[]): TimetableIssue | undefined =>
	issues.find((i) => i.severity === "error");

export function noteTimetableRun(
	progress: TimetableRunProgress,
	railway: PracticeRailway,
	after: SimView | null,
): TimetableRunProgress {
	if (!after || after.run === "prestart") return NOTHING_RUN;
	const xs = after.trains.flatMap(({ segs }) =>
		segs.filter((s) => s.gy === railway.westExit.gy).map(({ gx }) => gx),
	);
	return {
		passedSignal1:
			progress.passedSignal1 || xs.some((gx) => gx >= railway.signal1.gx),
		passedSignal2:
			progress.passedSignal2 || xs.some((gx) => gx >= railway.signal2.gx),
		called: progress.called || hasArrived(after),
		trainSeen: progress.trainSeen || after.trains.length > 0,
	};
}

function startDone(session: TimetableSession): boolean {
	const start = findStart(activeService(session))?.action;
	const { railway, timetable } = session;
	return (
		start !== undefined &&
		sameCell(start.rear, railway.westExit) &&
		sameCell(start.front, railway.nextCell) &&
		startsSoon(timetable, start)
	);
}

function stopDone(session: TimetableSession): boolean {
	const service = activeService(session);
	const start = findStart(service)?.action;
	const stop = findStop(service)?.action;
	return (
		stop !== undefined &&
		stop.location === session.railway.station &&
		stop.arrive !== undefined &&
		stop.depart !== undefined &&
		stop.depart > stop.arrive &&
		(start === undefined || stop.arrive >= start.time)
	);
}

function exitDone(session: TimetableSession): boolean {
	const service = activeService(session);
	const stop = findStop(service)?.action;
	const start = findStart(service)?.action;
	const finish = findExit(service)?.action;
	const earliest = stop?.depart ?? stop?.arrive ?? start?.time ?? 0;
	return (
		Boolean(finish?.exits.some((c) => sameCell(c, session.railway.eastExit))) &&
		(finish?.time ?? -1) >= earliest
	);
}

const route1Ready = ({ railway, operate, progress }: TimetableSession) =>
	progress.passedSignal1 ||
	routeSetEast(operate.view, railway.signal1, {
		gx: railway.signal2.gx - 1,
		gy: railway.signal2.gy,
	});

const route2Ready = ({ railway, operate, progress }: TimetableSession) =>
	progress.passedSignal2 ||
	routeSetEast(operate.view, railway.signal2, {
		gx: railway.signal2.gx + 1,
		gy: railway.signal2.gy,
	});

function startText(session: TimetableSession): string {
	const service = activeService(session);
	if (!service || session.selectedServiceRef !== service.ref) {
		return "Select your service on the left of the panel.";
	}
	const found = findStart(service);
	if (!found) {
		return "Open Add an action… and choose Start a new train.";
	}
	const { action: start, index } = found;
	if (session.pendingCellPick?.field === "rear") {
		return "Click the west exit on the map — the leftmost square of the line.";
	}
	if (session.pendingCellPick?.field === "front") {
		return "Click the square just to the right of the west exit.";
	}
	const { railway, timetable } = session;
	if (!sameCell(start.rear, railway.westExit)) {
		return session.selectedActionIndex === index
			? `Rear is at (${start.rear.gx}, ${start.rear.gy}), not your west exit. Press the crosshair next to Rear and click the west exit on the map.`
			: "Click the Start a new train row to open it, then set Rear to the west exit.";
	}
	if (!sameCell(start.front, railway.nextCell)) {
		return "Press the crosshair next to Front and click the square just to the right of the west exit.";
	}
	return `Set Time on Start a new train to ${formatSimTime(timetable.startTime)} so the train appears within ten minutes of when the day starts.`;
}

function stopText(session: TimetableSession): string {
	const service = activeService(session);
	const start = findStart(service)?.action;
	const stop = findStop(service)?.action;
	if (!stop) return "Open Add an action… and choose Stop at a location.";
	const { station } = session.railway;
	if (stop.location !== station) {
		return `In Stop at a location, choose ${station} as the Location.`;
	}
	const base = start?.time ?? session.timetable.startTime;
	return `Set Arrive to ${formatSimTime(base + 60)} and Depart to ${formatSimTime(base + 120)} so the train calls at ${station} and leaves a minute later.`;
}

function exitText(session: TimetableSession): string {
	const service = activeService(session);
	const stop = findStop(service)?.action;
	const start = findStart(service)?.action;
	const finish = findExit(service)?.action;
	if (!finish) return "Open Add an action… and choose Leave the map.";
	if (session.pendingCellPick?.field === "exit") {
		return "Click the east exit on the map — the rightmost square of the line.";
	}
	if (finish.exits.length === 0) {
		return "Press Add an exit, then press its crosshair and click the east exit on the map.";
	}
	if (!finish.exits.some((c) => sameCell(c, session.railway.eastExit))) {
		return "Press the crosshair next to Exit 1 and click the east exit on the map — the rightmost square of the line.";
	}
	const base = stop?.depart ?? stop?.arrive ?? start?.time ?? SUGGESTED_START;
	return `Set Time on Leave the map to ${formatSimTime(base + 60)}.`;
}

function operateGateText({ issues }: TimetableSession): string {
	const problem = firstError(issues);
	if (problem) {
		return `Fix this problem first: ${problem.message} Click the message at the bottom of the panel to jump to it.`;
	}
	return `No problems found. Press Operate at the top of the screen (or press ${key("modeOperate")}) to run your timetable.`;
}

function runText(session: TimetableSession): string {
	const { railway, operate } = session;
	if (!route1Ready(session)) {
		return `${cancelOffFirst(operate.cancelArmed)}Click the first signal, then the second signal, to set the route into ${railway.station}.`;
	}
	if (!route2Ready(session)) {
		return `${cancelOffFirst(operate.cancelArmed)}Now click the second signal, then the east exit, so the train can leave ${railway.station}.`;
	}
	return `Both routes are set. Press Faster (${key("operateFaster")}) twice for 4× speed, then press Run (${key("operateRunPause")}).`;
}

function watchText(session: TimetableSession): string {
	const { railway, progress, operate } = session;
	const service = activeService(session);
	const start = findStart(service)?.action;
	if (!progress.trainSeen) {
		const when = formatSimTime(start?.time ?? session.timetable.startTime);
		return `Your train enters at the west exit at ${when}.`;
	}
	const depart = findStop(service)?.action.depart;
	if (
		depart !== undefined &&
		operate.view?.trains.some(({ status }) => status === "dwelling")
	) {
		return `Your train is standing at ${railway.station}. It leaves at ${formatSimTime(depart)}, or as soon as it can if it is late.`;
	}
	return progress.called
		? `Your train called at ${railway.station} and is heading out at the east exit.`
		: `Your train is on its way into ${railway.station}. Watch it stop and wait for its departure time.`;
}

const STEPS: readonly Step[] = [
	{
		title: "Set when the day starts",
		done: (s) => {
			const start = findStart(activeService(s))?.action;
			return (
				s.timetable.startTime > 0 ||
				(start !== undefined && startsSoon(s.timetable, start))
			);
		},
		text: () =>
			"Set Day starts at the top of the panel to 06:00. Leaving it at 00:00 makes a 06:00 train wait six hours to appear.",
	},
	{
		title: "Add a service",
		done: (s) => s.timetable.services.length > 0,
		text: () =>
			"Press Add a service at the bottom-left of the panel. The editor gives it a headcode and a default train.",
	},
	{
		title: "Start a new train",
		done: startDone,
		text: startText,
	},
	{
		title: "Stop at the station",
		done: stopDone,
		text: stopText,
	},
	{
		title: "Leave the map",
		done: exitDone,
		text: exitText,
	},
	{
		title: "Open Operate",
		done: (s) => s.mode === "operate" && !firstError(s.issues),
		text: operateGateText,
	},
	{
		title: "Set both routes and press Run",
		done: (s) =>
			route1Ready(s) &&
			route2Ready(s) &&
			s.operate.view !== null &&
			s.operate.view.run !== "prestart",
		text: runText,
	},
	{
		title: "Watch your train",
		done: ({ progress, operate }) =>
			progress.called &&
			progress.trainSeen &&
			operate.view?.trains.length === 0,
		text: watchText,
	},
	{
		title: "That's it",
		done: () => false,
		text: () =>
			"You wrote a timetable and ran your train from start to finish. Next, try a ready-made railway with a full timetable.",
	},
];

export const TIMETABLE_STEPS = STEPS.length;

export function timetableCard(session: TimetableSession): LessonCard {
	const index = STEPS.findIndex(({ done }) => !done(session));
	const step = STEPS[index];
	if (!step) throw new Error("The last tutorial step is never done.");
	const inOperate = session.mode === "operate";
	const stopIndex = findStop(activeService(session))?.index ?? 1;
	const wrong = inOperate
		? operateProblem(session.operate, {
				called: session.progress.called,
				trainSeen: session.progress.trainSeen,
				stopIndex,
				missedMessage:
					"Your train can no longer finish its journey as booked. Press Start again to retry the session — your timetable is kept.",
			})
		: null;
	const hints = inOperate ? operateHints(session.operate.view) : "";
	const started =
		inOperate &&
		session.operate.view !== null &&
		session.operate.view.run !== "prestart";
	return {
		step: index + 1,
		title: step.title,
		text: wrong ?? step.text(session) + hints,
		stuck: wrong !== null,
		canNext: false,
		canRestart: started || wrong !== null,
	};
}
