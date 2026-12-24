import { operateLesson } from "#/lib/operateLesson";
import { startScenarioLesson } from "#/lib/startScenarioLesson";
import type { WelcomeResult } from "#/lib/welcomeActions";
import { TUTORIAL } from "#/scenarios";

export const startTutorial = (): Promise<WelcomeResult> =>
	startScenarioLesson(TUTORIAL, operateLesson);
