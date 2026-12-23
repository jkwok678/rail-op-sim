import { placement } from "#/editor/placement";
import { BUILD_STEPS, type BuildSession, buildCard } from "#/lib/buildTutorial";
import type { Lesson } from "#/lib/lesson";
import {
	EMPTY_LINE,
	type PracticeLine,
	readPracticeLine,
} from "#/lib/practiceLine";
import { after } from "#/lib/timers";
import { continueToTimetableTutorial } from "#/lib/timetableLesson";
import { frameCells } from "#/lib/viewportActions";
import { startNewRailway, type WelcomeResult } from "#/lib/welcomeActions";
import { useEditorStore } from "#/store/editor-store";
import type { PromptHost } from "#/store/replace-prompt-store";
import { beginLesson } from "#/store/tutorial-store";

/** why: room for the line to the right of the Add panel, which hides the left of the map. */
const ROOM = [
	{ gx: -6, gy: 4 },
	{ gx: 11, gy: -4 },
];

/** why: the map cannot be watched, but the controller publishes a new status after every change to it. */
const readLine = (): PracticeLine =>
	placement.current ? readPracticeLine(placement.current.map) : EMPTY_LINE;

const buildLesson: Lesson = {
	steps: BUILD_STEPS,
	modes: ["railway"],
	finish: {
		label: "Write a timetable",
		run: () => void continueToTimetableTutorial(),
	},
	restart: () => void startBuildTutorial("dialog"),
	watch(report) {
		let line = readLine();
		let introRead = false;
		const update = () => {
			const editor = useEditorStore.getState();
			introRead ||= (editor.trackStatus?.total ?? 0) > 0;
			const session: BuildSession = { introRead, line, editor };
			report(buildCard(session));
		};
		const stop = useEditorStore.subscribe(({ trackStatus }, before) => {
			if (trackStatus !== before.trackStatus) line = readLine();
			update();
		});
		update();
		return {
			next: () => {
				introRead = true;
				update();
			},
			stop,
		};
	},
};

export async function startBuildTutorial(
	host: PromptHost = "welcome",
): Promise<WelcomeResult> {
	const result = await startNewRailway(host);
	if (!result.ok) return result;
	after(0, () => frameCells(placement.current?.viewport, ROOM));
	beginLesson(buildLesson);
	return result;
}
