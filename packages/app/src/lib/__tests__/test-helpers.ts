import {
	emptyCounters,
	type SimView,
	type TrainView,
} from "@rail-op-sim/shared";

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
			signals: [],
			points: [],
			levelCrossings: [],
			routes: [],
			lockedRoutes: [],
			pendingRoute: null,
			trains: [],
			arrivals: [],
			actionsDue: [],
			counters: emptyCounters(),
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
		workingDone: false,
		signallerControl: false,
		signallerMode: "stop",
		canRestoreTimetable: false,
		followOnServiceRef: null,
		reminder: null,
		callingOnAllowed: false,
		...overrides,
	};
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
