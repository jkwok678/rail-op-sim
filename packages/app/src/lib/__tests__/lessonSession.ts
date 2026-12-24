import type { Cell } from "@rail-op-sim/shared";
import { expect } from "vitest";
import { startEngineHost } from "#/host/engine-host";
import type { Lesson } from "#/lib/lesson";
import { applyOperateIntent } from "#/lib/operateActions";
import { loadScenario } from "#/lib/welcomeActions";
import type { Scenario } from "#/scenarios";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { closeSimSession, openSimSession } from "#/store/sim-bridge";
import {
	beginLesson,
	endTutorial,
	useTutorialStore,
} from "#/store/tutorial-store";
import { memoryTransports } from "#/transport/__tests__/memory";
import type { EngineToHost, HostToEngine } from "#/transport/types";
import { defined } from "./test-helpers";

/** A tutorial's own railway in the real engine host, on a clock the test moves. */
export async function lessonSession(scenario: Scenario) {
	const documents = await loadScenario(scenario, scenario.defaultTimetable);
	let now = 0;
	let frame: () => void = () => {};

	const open = () => {
		const [host, engine] = memoryTransports<HostToEngine, EngineToHost>();
		startEngineHost(
			engine,
			{
				now: () => now,
				schedule: (run) => {
					frame = run;
					return () => {
						frame = () => {};
					};
				},
			},
			() => 0,
		);
		openSimSession(documents.railway.map, documents.timetable.timetable, host);
	};
	const card = () => defined(useTutorialStore.getState().card, "tutorial");

	return {
		...documents,
		open,
		card,
		view: () => defined(useOperateStore.getState().view, "view"),
		begin(lesson: Lesson) {
			useModeStore.setState({
				mode: "operate",
				confirmLeaveOperate: () => true,
			});
			useOperateStore.getState().reset();
			open();
			beginLesson(lesson);
		},
		end() {
			endTutorial();
			closeSimSession();
		},
		/** Gives the real seconds it took. */
		runUntil(done: () => boolean, realSeconds = 60): number {
			const from = now;
			while (!done()) {
				if (now - from > realSeconds * 1000) {
					throw new Error(`still at: ${card().title} — ${card().text}`);
				}
				now += 100;
				frame();
			}
			return (now - from) / 1000;
		},
		async setRoute(from: Cell, to: Cell) {
			const kind = "preferred";
			await applyOperateIntent({ type: "startRoute", at: from, kind });
			const { routeStart } = useOperateStore.getState();
			await applyOperateIntent({
				type: "finishRoute",
				from: defined(routeStart, "route start"),
				to,
				via: [],
				kind,
			});
			expect(useOperateStore.getState().notice).toBeNull();
		},
	};
}
