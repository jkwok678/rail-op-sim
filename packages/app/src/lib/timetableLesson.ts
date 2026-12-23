import { placement } from "#/editor/placement";
import { frameRailway } from "#/lib/frameRailway";
import type { Lesson } from "#/lib/lesson";
import {
	type PracticeRailway,
	practiceRailway,
	readPracticeLine,
} from "#/lib/practiceLine";
import {
	NOTHING_RUN,
	noteTimetableRun,
	TIMETABLE_STEPS,
	timetableCard,
} from "#/lib/timetableTutorial";
import {
	loadScenario,
	startTimetableOn,
	type WelcomeResult,
} from "#/lib/welcomeActions";
import { TUTORIAL } from "#/scenarios";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import type { PromptHost } from "#/store/replace-prompt-store";
import { restartSimSession } from "#/store/sim-bridge";
import { useTimetableStore } from "#/store/timetable-store";
import { beginLesson } from "#/store/tutorial-store";
import { useWelcomeStore } from "#/store/welcome-store";

function chooseRailway(): void {
	const { show, setStep } = useWelcomeStore.getState();
	show();
	setStep("operate");
}

function createTimetableLesson(railway: PracticeRailway): Lesson {
	return {
		steps: TIMETABLE_STEPS,
		modes: ["timetable", "operate"],
		finish: { label: "Choose a railway", run: chooseRailway },
		restart: restartSimSession,
		watch(report) {
			let progress = NOTHING_RUN;
			const update = () => {
				const tt = useTimetableStore.getState();
				report(
					timetableCard({
						railway,
						mode: useModeStore.getState().mode,
						timetable: tt.timetable,
						issues: tt.issues,
						selectedServiceRef: tt.selectedServiceRef,
						selectedActionIndex: tt.selectedActionIndex,
						pendingCellPick: tt.pendingCellPick,
						operate: useOperateStore.getState(),
						progress,
					}),
				);
			};
			const stops = [
				useTimetableStore.subscribe(update),
				useModeStore.subscribe(({ mode }, { mode: before }) => {
					if (mode !== before) {
						if (mode !== "operate") progress = NOTHING_RUN;
						// why: each mode's side panel leaves a different width for the map.
						if (mode !== "railway") frameRailway();
					}
					update();
				}),
				useOperateStore.subscribe(({ view }, { view: before }) => {
					if (view !== before) {
						progress = noteTimetableRun(progress, railway, view);
					}
					update();
				}),
			];
			update();
			return {
				next: () => {},
				stop: () => {
					for (const stop of stops) stop();
				},
			};
		},
	};
}

function readCurrentRailway(): PracticeRailway | null {
	const map = placement.current?.map;
	return map ? practiceRailway(readPracticeLine(map)) : null;
}

/** why: opens the ready-made line when the user starts here instead of coming from the build tutorial. */
export async function startTimetableTutorial(
	host: PromptHost = "welcome",
): Promise<WelcomeResult> {
	const { railway } = await loadScenario(TUTORIAL, TUTORIAL.defaultTimetable);
	const result = await startTimetableOn(railway, host);
	if (!result.ok) return result;
	const practice = readCurrentRailway();
	if (practice) beginLesson(createTimetableLesson(practice));
	return result;
}

/** why: keeps the railway the user just built instead of replacing it with the ready-made one. */
export async function continueToTimetableTutorial(): Promise<WelcomeResult> {
	const practice = readCurrentRailway();
	if (!practice) return startTimetableTutorial("dialog");
	if (!useModeStore.getState().setMode("timetable")) {
		return { ok: false, message: "Could not open Timetable mode." };
	}
	frameRailway();
	beginLesson(createTimetableLesson(practice));
	return { ok: true };
}
