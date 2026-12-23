import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lessonCard, lessonStub } from "#/lib/__tests__/test-helpers";
import { useModeStore } from "#/store/mode-store";
import {
	beginLesson,
	endTutorial,
	finishLesson,
	nextStep,
	useTutorialStore,
} from "#/store/tutorial-store";

const state = () => useTutorialStore.getState();

beforeEach(() => {
	useModeStore.setState({ mode: "timetable" });
});

afterEach(endTutorial);

describe("a running lesson", () => {
	it("shows its first card at once, then each one that differs", () => {
		const { lesson, report } = lessonStub({ modes: ["timetable"] });
		beginLesson(lesson);
		expect(state()).toEqual({ lesson, card: lessonCard() });

		const changed = vi.fn();
		const stop = useTutorialStore.subscribe(changed);
		report(lessonCard());
		expect(changed).not.toHaveBeenCalled();
		report(lessonCard({ step: 2 }));
		expect(state().card?.step).toBe(2);
		stop();
	});

	it("goes on through every mode it uses, and ends in any other", () => {
		const { lesson, stop } = lessonStub({ modes: ["timetable", "operate"] });
		beginLesson(lesson);
		useModeStore.setState({ mode: "operate" });
		useModeStore.setState({ mode: "timetable" });
		expect(state().lesson).toBe(lesson);
		useModeStore.setState({ mode: "railway" });
		expect(state()).toEqual({ lesson: null, card: null });
		expect(stop).toHaveBeenCalledOnce();
	});

	it("is stopped when another begins", () => {
		const first = lessonStub({ modes: ["timetable"] });
		const second = lessonStub({ modes: ["timetable"] });
		beginLesson(first.lesson);
		beginLesson(second.lesson);
		expect(first.stop).toHaveBeenCalledOnce();
		nextStep();
		expect(first.next).not.toHaveBeenCalled();
		expect(second.next).toHaveBeenCalledOnce();
	});

	it("can lead straight into another", () => {
		const second = lessonStub({ modes: ["timetable"] });
		const first = lessonStub({
			modes: ["timetable"],
			finish: { label: "Next one", run: () => beginLesson(second.lesson) },
		});
		beginLesson(first.lesson);
		finishLesson();
		expect(state().lesson).toBe(second.lesson);
	});
});
