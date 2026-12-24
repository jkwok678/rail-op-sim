import { startBuildTutorial } from "#/lib/buildLesson";
import { sessionLesson } from "#/lib/sessionLesson";
import {
	NOTHING_DONE,
	noteProgress,
	TUTORIAL_STEPS,
	tutorialCard,
} from "#/lib/tutorial";

export const operateLesson = sessionLesson({
	steps: TUTORIAL_STEPS,
	finish: {
		label: "Build a railway",
		run: () => void startBuildTutorial("dialog"),
	},
	nothingDone: NOTHING_DONE,
	note: noteProgress,
	card: tutorialCard,
});
