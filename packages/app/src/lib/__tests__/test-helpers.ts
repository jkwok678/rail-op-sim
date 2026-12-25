import {
	emptyCounters,
	emptyScoring,
	type SimView,
	type TrainView,
} from "@rail-op-sim/shared";
import { vi } from "vitest";
import type { Lesson, LessonCard } from "#/lib/lesson";

// Shared assertions for the app tests, matching packages/shared's
// railway/__tests__/test-helpers.ts. They narrow a nullable lookup to its
// value and fail the test with a readable message when it is missing, in
// place of a `!` that would surface later as a TypeError.

/** Returns `value`, failing the test if it is `null` or `undefined`. */
export function defined<T>(value: T | null | undefined, what = "value"): T {
	if (value === null || value === undefined) {
		throw new Error(`expected ${what} to be defined, got ${value}`);
	}
	return value;
}

export function simView(overrides: Partial<SimView> = {}): SimView {
	return Object.assign(
		{
			time: 0,
			run: "prestart" as const,
			speed: 1,
			message: null,
			signals: [],
			points: [],
			levelCrossings: [],
			routes: [],
			lockedRoutes: [],
			pendingRoute: null,
			trains: [],
			arrivals: [],
			upcoming: [],
			actionsDue: [],
			counters: emptyCounters(),
			scoring: emptyScoring(),
			disruptions: {
				delays: "none" as const,
				trainFailureHours: 0,
				failures: "none" as const,
			},
			failures: [],
		},
		overrides,
	);
}

export function trainView(overrides: Partial<TrainView> = {}): TrainView {
	return {
		id: 1,
		headcode: "",
		description: "",
		status: "running",
		wait: null,
		speedKmh: 50,
		segs: [],
		next: "",
		timetableIndex: 0,
		arrived: false,
		workingDone: false,
		signallerControl: false,
		signallerMode: "stop",
		canRestoreTimetable: false,
		followOnServiceRef: null,
		reminder: null,
		callingOnAllowed: false,
		failed: false,
		...overrides,
	};
}

export const lessonCard = (
	overrides: Partial<LessonCard> = {},
): LessonCard => ({
	step: 1,
	title: "Begin",
	text: "Read this.",
	stuck: false,
	canNext: true,
	canRestart: false,
	...overrides,
});

/** A lesson with nothing to teach, whose card the test sets with `report`. */
export function lessonStub(overrides: Partial<Lesson> = {}) {
	let show: (card: LessonCard) => void = () => {};
	const next = vi.fn();
	const stop = vi.fn();
	const lesson: Lesson = {
		steps: 3,
		modes: ["railway"],
		finish: { label: "Go on", run: vi.fn() },
		restart: vi.fn(),
		watch(report) {
			show = report;
			report(lessonCard());
			return { next, stop };
		},
		...overrides,
	};
	return { lesson, next, stop, report: (card: LessonCard) => show(card) };
}

export function expectInstance<T>(
	value: unknown,
	ctor: abstract new (...args: never[]) => T,
	what = ctor.name,
): T {
	if (!(value instanceof ctor)) {
		throw new Error(`expected ${what} to be ${ctor.name}`);
	}
	return value;
}
