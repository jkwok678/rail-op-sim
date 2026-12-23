import { operateLesson } from "#/lib/operateLesson";
import {
	loadScenario,
	operateWith,
	type WelcomeResult,
} from "#/lib/welcomeActions";
import { TUTORIAL } from "#/scenarios";
import { beginLesson } from "#/store/tutorial-store";

export async function startTutorial(): Promise<WelcomeResult> {
	const { railway, timetable } = await loadScenario(
		TUTORIAL,
		TUTORIAL.defaultTimetable,
	);
	const result = await operateWith(railway, timetable);
	if (result.ok) beginLesson(operateLesson);
	return result;
}
