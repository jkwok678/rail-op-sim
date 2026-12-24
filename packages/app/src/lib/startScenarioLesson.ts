import type { Lesson } from "#/lib/lesson";
import {
	loadScenario,
	operateWith,
	type WelcomeResult,
} from "#/lib/welcomeActions";
import type { Scenario } from "#/scenarios";
import type { PromptHost } from "#/store/replace-prompt-store";
import { beginLesson } from "#/store/tutorial-store";

export async function startScenarioLesson(
	scenario: Scenario,
	lesson: Lesson,
	host: PromptHost = "welcome",
): Promise<WelcomeResult> {
	const { railway, timetable } = await loadScenario(
		scenario,
		scenario.defaultTimetable,
	);
	const result = await operateWith(railway, timetable, host);
	if (result.ok) beginLesson(lesson);
	return result;
}
