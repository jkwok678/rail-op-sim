import { type RouteKind, stepSpeed } from "@rail-op-sim/shared";
import type { OperateIntent } from "#/lib/operateInput";
import { useOperateStore } from "#/store/operate-store";
import { simCommand } from "#/store/sim-bridge";

/** why: one place, so the operate panel and the keyboard cannot disagree. */

export function runOrPause(): void {
	const run = useOperateStore.getState().view?.run;
	void simCommand({ type: run === "running" ? "pause" : "run" });
}

export function changeSpeed(direction: 1 | -1): void {
	const speed = useOperateStore.getState().view?.speed ?? 1;
	void simCommand({ type: "setSpeed", speed: stepSpeed(speed, direction) });
}

export function chooseRouteKind(kind: RouteKind): void {
	useOperateStore.getState().setRouteKind(kind);
}

/** why: a half-made route is dropped, because the clicks it was waiting for may now be on a route. */
export async function setAllAutoRoutes(): Promise<void> {
	const result = await simCommand({ type: "setAllAutoRoutes" });
	if (result.ok) useOperateStore.getState().setRouteStart(null);
}

export function toggleRouteCancel(): void {
	const s = useOperateStore.getState();
	s.setCancelArmed(!s.cancelArmed);
}

export function toggleCallOn(): void {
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

export async function applyOperateIntent(intent: OperateIntent): Promise<void> {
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
			if (!result.ok && result.canLock) {
				useOperateStore.getState().openLockPrompt(intent.at);
			}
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

/**
 * why: sends the same cancel again with a lock. The clock has run on since the
 * first answer, so the engine decides afresh: an ordinary cancel or a refusal
 * is as right as a lock.
 */
export async function lockRoute(): Promise<void> {
	const store = useOperateStore.getState();
	const at = store.lockPrompt;
	if (!at) return;
	store.closeLockPrompt();
	await simCommand({ type: "cancelRoute", at, lock: true });
}

export function keepRoute(): void {
	useOperateStore.getState().closeLockPrompt();
}
