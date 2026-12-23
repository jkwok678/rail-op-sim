import type { AppMode } from "#/store/mode-store";

export interface LessonCard {
	/** why: from 1, and out of the lesson's `steps`. */
	step: number;
	title: string;
	text: string;
	/** why: the lesson can only go on after Start again. */
	stuck: boolean;
	canNext: boolean;
	canRestart: boolean;
}

export interface LessonWatch {
	/** why: the first step is only read, so no action of the user's ends it. */
	next: () => void;
	stop: () => void;
}

/**
 * why: a lesson keeps its own progress and reports only the card to show, so
 * the store and the card know nothing of what each lesson looks at.
 */
export interface Lesson {
	steps: number;
	/** why: entering any other mode ends the lesson. */
	modes: readonly AppMode[];
	finish: { label: string; run: () => void };
	restart: () => void;
	/** why: reports the first card before it returns. */
	watch: (report: (card: LessonCard) => void) => LessonWatch;
}
