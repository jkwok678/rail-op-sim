import {
	CONTROL_STEPS,
	controlCard,
	NOTHING_CONTROLLED,
	noteControl,
} from "#/lib/controlTutorial";
import { sessionLesson } from "#/lib/sessionLesson";
import { startScenarioLesson } from "#/lib/startScenarioLesson";
import type { WelcomeResult } from "#/lib/welcomeActions";
import { TUTORIAL } from "#/scenarios";
import type { PromptHost } from "#/store/replace-prompt-store";
import { useWelcomeStore } from "#/store/welcome-store";

function chooseRailway(): void {
	const { show, setStep } = useWelcomeStore.getState();
	show();
	setStep("operate");
}

export const controlLesson = sessionLesson({
	steps: CONTROL_STEPS,
	finish: { label: "Choose a railway", run: chooseRailway },
	nothingDone: NOTHING_CONTROLLED,
	note: noteControl,
	card: controlCard,
});

export const startControlTutorial = (
	host: PromptHost = "welcome",
): Promise<WelcomeResult> => startScenarioLesson(TUTORIAL, controlLesson, host);
