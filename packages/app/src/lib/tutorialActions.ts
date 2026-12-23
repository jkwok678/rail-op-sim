import {
	loadScenario,
	operateWith,
	type WelcomeResult,
} from "#/lib/welcomeActions";
import { TUTORIAL } from "#/scenarios";
import { beginTutorial, endTutorial } from "#/store/tutorial-store";
import { useWelcomeStore } from "#/store/welcome-store";

export async function startTutorial(): Promise<WelcomeResult> {
	const { railway, timetable } = await loadScenario(
		TUTORIAL,
		TUTORIAL.defaultTimetable,
	);
	const result = await operateWith(railway, timetable);
	if (result.ok) beginTutorial();
	return result;
}

export function chooseRailway(): void {
	endTutorial();
	const { show, setStep } = useWelcomeStore.getState();
	show();
	setStep("operate");
}
