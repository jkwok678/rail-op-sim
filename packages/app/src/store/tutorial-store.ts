import { create } from "zustand";
import { shallow } from "zustand/shallow";
import type { Lesson, LessonCard, LessonWatch } from "#/lib/lesson";
import { useModeStore } from "#/store/mode-store";

/** why: kept in memory only, so a reload resumes the work as normal without the tutorial. */
export interface TutorialState {
	/** why: null, with its card, while no tutorial is running. */
	lesson: Lesson | null;
	card: LessonCard | null;
}

export const useTutorialStore = create<TutorialState>(() => ({
	lesson: null,
	card: null,
}));

let watch: LessonWatch | null = null;
let stopWatchingMode: () => void = () => {};

export function endTutorial(): void {
	watch?.stop();
	watch = null;
	stopWatchingMode();
	useTutorialStore.setState({ lesson: null, card: null });
}

/** why: a lesson reports on every change it sees, up to ten times a second, and most leave the card the same. */
function showCard(card: LessonCard): void {
	if (shallow(card, useTutorialStore.getState().card)) return;
	useTutorialStore.setState({ card });
}

export function beginLesson(lesson: Lesson): void {
	endTutorial();
	useTutorialStore.setState({ lesson });
	watch = lesson.watch(showCard);
	stopWatchingMode = useModeStore.subscribe(({ mode }) => {
		if (!lesson.modes.includes(mode)) endTutorial();
	});
}

export function nextStep(): void {
	watch?.next();
}

/** why: ended first, because what follows may be another lesson. */
export function finishLesson(): void {
	const { lesson } = useTutorialStore.getState();
	endTutorial();
	lesson?.finish.run();
}
