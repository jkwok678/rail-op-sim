import { startControlTutorial } from "#/lib/controlLesson";
import {
	NO_TRAINS_PASSED,
	notePass,
	PASS_STEPS,
	passCard,
} from "#/lib/passTutorial";
import { sessionLesson } from "#/lib/sessionLesson";
import { startScenarioLesson } from "#/lib/startScenarioLesson";
import type { WelcomeResult } from "#/lib/welcomeActions";
import { PASSING_LOOP } from "#/scenarios";
import type { PromptHost } from "#/store/replace-prompt-store";

export const passLesson = sessionLesson({
	steps: PASS_STEPS,
	finish: {
		label: "Take control of a train",
		run: () => void startControlTutorial("dialog"),
	},
	nothingDone: NO_TRAINS_PASSED,
	note: notePass,
	card: passCard,
});

export const startPassTutorial = (
	host: PromptHost = "welcome",
): Promise<WelcomeResult> =>
	startScenarioLesson(PASSING_LOOP, passLesson, host);
