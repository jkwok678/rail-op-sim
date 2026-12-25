import {
	type Cell,
	type DisruptionLevel,
	type RouteKind,
	stepSpeed,
} from "@rail-op-sim/shared";
import { downloadBlob, saveProblem } from "#/lib/documentFile";
import type { OperateIntent } from "#/lib/operateInput";
import {
	performanceLogFileName,
	performanceLogText,
} from "#/lib/performanceLog";
import { primeWarningSound } from "#/lib/warningSound";
import { type LockPrompt, useOperateStore } from "#/store/operate-store";
import { fetchFullLog, quietSimCommand, simCommand } from "#/store/sim-bridge";
import { useTimetableStore } from "#/store/timetable-store";

/** why: one place, so the operate panel and the keyboard cannot disagree. */

/** why: bumps when a hover hold is superseded or dropped, so an older resume reply cannot clear a newer one. */
let warningResumeSeq = 0;

function clearWarningHold(): void {
	warningResumeSeq++;
	const store = useOperateStore.getState();
	if (store.clockHeldByWarnings) store.setClockHeldByWarnings(false);
	if (store.warningResume !== "none") store.setWarningResume("none");
}

export function runOrPause(): void {
	// why: browsers keep sound off until the player has acted, and pressing Run is that act.
	primeWarningSound();
	// why: an explicit Run/Pause while hovering overrides the warning hold, so leaving the list does not undo it.
	clearWarningHold();
	const run = useOperateStore.getState().view?.run;
	void simCommand({ type: run === "running" ? "pause" : "run" });
}

export function changeSpeed(direction: 1 | -1): void {
	primeWarningSound();
	const speed = useOperateStore.getState().view?.speed ?? 1;
	void simCommand({ type: "setSpeed", speed: stepSpeed(speed, direction) });
}

export function jumpClock(minutes: number): void {
	primeWarningSound();
	void simCommand({ type: "jumpClock", minutes });
}

export function setDelayMode(mode: DisruptionLevel): void {
	primeWarningSound();
	void simCommand({ type: "setDelayMode", mode });
}

export function setFailureMode(mode: DisruptionLevel): void {
	primeWarningSound();
	void simCommand({ type: "setFailureMode", mode });
}

export function setTrainFailureHours(hours: number): void {
	primeWarningSound();
	void simCommand({ type: "setTrainFailureRate", hours });
}

export function chooseRouteKind(kind: RouteKind): void {
	primeWarningSound();
	useOperateStore.getState().setRouteKind(kind);
}

/** why: a half-made route is dropped, because the clicks it was waiting for may now be on a route. */
export async function setAllAutoRoutes(): Promise<void> {
	primeWarningSound();
	const result = await simCommand({ type: "setAllAutoRoutes" });
	if (result.ok) useOperateStore.getState().setRouteStart(null);
}

export function toggleRouteCancel(): void {
	primeWarningSound();
	const s = useOperateStore.getState();
	s.setCancelArmed(!s.cancelArmed);
}

export function toggleCallOn(): void {
	primeWarningSound();
	const s = useOperateStore.getState();
	if (!s.callOnArmed && !s.view?.trains.some((t) => t.callingOnAllowed)) return;
	s.setCallOnArmed(!s.callOnArmed);
}

export function toggleSummary(): void {
	useOperateStore.getState().toggleSummary();
}

export function toggleLog(): void {
	useOperateStore.getState().toggleLog();
}

/**
 * why: RailOS writes this file when operation stops. A page cannot write one
 * unasked, so the signaller saves it from the panel, at any time.
 */
export async function savePerformanceLog(): Promise<void> {
	const store = useOperateStore.getState();
	const { view } = store;
	if (!view) return;
	const log = await fetchFullLog();
	if (!log) {
		store.setNotice(saveProblem(new Error("The simulation is not running.")));
		return;
	}
	const { timetable } = useTimetableStore.getState();
	const text = performanceLogText({
		log,
		timetableTitle: timetable.title,
		startTime: timetable.startTime,
		// why: the view as it is after the wait, so the summary matches the lines just read.
		view: useOperateStore.getState().view ?? view,
	});
	downloadBlob(
		new Blob([text], { type: "text/plain" }),
		performanceLogFileName(new Date(), timetable.title),
	);
}

export function toggleActionsDue(): void {
	useOperateStore.getState().toggleActionsDue();
}

export function toggleNextIn(): void {
	useOperateStore.getState().toggleNextIn();
}

export async function applyOperateIntent(intent: OperateIntent): Promise<void> {
	if (intent.type !== "none") primeWarningSound();
	const store = useOperateStore.getState();
	if (intent.type === "openTrainMenu") {
		store.openTrainMenu(intent.trainId, intent.screenX, intent.screenY);
		return;
	}
	if (store.trainMenu) store.closeTrainMenu();
	switch (intent.type) {
		case "none":
			return;
		case "abandonRoute":
			store.setRouteStart(null);
			store.setNotice(null);
			return;
		case "startRoute": {
			const result = await simCommand({
				type: "checkRouteStart",
				at: intent.at,
				kind: intent.kind,
			});
			if (result.ok) useOperateStore.getState().setRouteStart(intent.at);
			return;
		}
		case "finishRoute": {
			const result = await simCommand({
				type: "setRoute",
				from: intent.from,
				to: intent.to,
				kind: intent.kind,
				via: intent.via,
			});
			// why: a refused end leaves the start in place, so another end can be tried.
			if (result.ok) useOperateStore.getState().setRouteStart(null);
			return;
		}
		case "addVia":
			store.addRouteVia(intent.at);
			return;
		case "cancelRoute": {
			const result = await simCommand({ type: "cancelRoute", at: intent.at });
			if (!result.ok && result.canLock) offerLock(intent.at);
			return;
		}
		case "callOn":
			store.setCallOnArmed(false);
			await simCommand({ type: "callOn", at: intent.at });
			return;
		case "togglePoints":
			await simCommand({ type: "togglePoints", at: intent.at });
			return;
		case "toggleCrossing":
			await simCommand({ type: "toggleCrossing", at: intent.at });
			return;
	}
}

/** why: RailOS stops the clock while it asks, so the train does not run on as the signaller reads. */
function offerLock(at: Cell): void {
	const store = useOperateStore.getState();
	const clockWasRunning = store.view?.run === "running";
	if (clockWasRunning) void quietSimCommand({ type: "pause" });
	store.openLockPrompt({ at, clockWasRunning });
}

function takeLockPrompt(): LockPrompt | null {
	const { lockPrompt, closeLockPrompt } = useOperateStore.getState();
	closeLockPrompt();
	return lockPrompt;
}

/** why: sent without waiting for the answer before it, so it cannot start the clock of a session opened since. */
function restartClock(prompt: LockPrompt): void {
	if (prompt.clockWasRunning) void quietSimCommand({ type: "run" });
}

/**
 * why: sends the same cancel again with a lock. The clock may have run on for
 * a moment before it stopped, so the engine decides afresh: an ordinary cancel
 * or a refusal is as right as a lock.
 */
export async function lockRoute(): Promise<void> {
	const prompt = takeLockPrompt();
	if (!prompt) return;
	const answer = simCommand({ type: "cancelRoute", at: prompt.at, lock: true });
	restartClock(prompt);
	await answer;
}

export function keepRoute(): void {
	const prompt = takeLockPrompt();
	if (prompt) restartClock(prompt);
}

/**
 * why: RailOS stops the clock while the pointer is over a warning (InterfaceUnit.cpp:10633).
 * Only a clock this started is started again, so a pause the player chose stays.
 */
export function holdClockForWarnings(hold: boolean): void {
	const store = useOperateStore.getState();
	if (hold) {
		const runningOrResuming =
			store.view?.run === "running" || store.warningResume !== "none";
		if (store.clockHeldByWarnings || !runningOrResuming) return;
		warningResumeSeq++;
		store.setWarningResume("none");
		store.setClockHeldByWarnings(true);
		void quietSimCommand({ type: "pause" });
		return;
	}
	if (!store.clockHeldByWarnings) return;
	store.setClockHeldByWarnings(false);
	const seq = ++warningResumeSeq;
	store.setWarningResume("sent");
	// why: sent whatever the view says, as the pointer can leave before the view has caught up with the pause. A clock already running refuses it.
	void quietSimCommand({ type: "run" }).then(
		(result) => {
			if (seq !== warningResumeSeq) return;
			useOperateStore.getState().setWarningResume(result.ok ? "acked" : "none");
		},
		() => {
			if (seq !== warningResumeSeq) return;
			useOperateStore.getState().setWarningResume("none");
		},
	);
}
