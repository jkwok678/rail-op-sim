import type { Service, Timetable } from "@rail-op-sim/shared";
import { numRuns, timetableArb } from "@rail-op-sim/shared/testing";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	EMPTY_HISTORY,
	recordEdit,
	stepBack,
	stepForward,
	type TimetableHistory,
} from "#/lib/timetableHistory";
import { defined } from "./test-helpers";

const start: Timetable = {
	version: 1,
	startTime: 0,
	services: [
		{
			ref: "1A01",
			actions: [
				{ kind: "stop", location: "Ashfield", arrive: 60, depart: 120 },
				{ kind: "finishExit", time: 300, exits: [{ gx: 1, gy: 1 }] },
			],
		},
	],
};

const withService = (from: Timetable, patch: Partial<Service>): Timetable => ({
	...from,
	services: from.services.map((s) => ({ ...s, ...patch })),
});

const withStop = (
	from: Timetable,
	times: { arrive?: number; depart?: number },
): Timetable =>
	withService(from, {
		actions: defined(from.services[0], "service").actions.map((a) =>
			a.kind === "stop" ? { ...a, ...times } : a,
		),
	});

const withExits = (from: Timetable, count: number): Timetable =>
	withService(from, {
		actions: defined(from.services[0], "service").actions.map((a) =>
			a.kind === "finishExit"
				? {
						...a,
						exits: Array.from({ length: count }, () => ({ gx: 0, gy: 0 })),
					}
				: a,
		),
	});

function record(...versions: Timetable[]): TimetableHistory {
	let history = EMPTY_HISTORY;
	versions.slice(1).forEach((after, i) => {
		history = recordEdit(history, defined(versions[i], "before"), after);
	});
	return history;
}

describe("recordEdit", () => {
	it("counts typing in one field as one step", () => {
		const history = record(
			start,
			withService(start, { description: "L" }),
			withService(start, { description: "Lo" }),
			withService(start, { description: "Local" }),
		);
		expect(history.past).toEqual([start]);
	});

	it("starts another step for another field of the same action", () => {
		const arrived = withStop(start, { arrive: 70 });
		const departed = withStop(arrived, { depart: 130 });
		expect(record(start, arrived, departed).past).toEqual([start, arrived]);
	});

	it("starts another step for a field that was left and returned to", () => {
		const first = withService(start, { description: "Local" });
		const second = withService(start, { description: "Local train" });
		const left = { ...record(start, first), openField: null };
		expect(recordEdit(left, first, second).past).toEqual([start, first]);
	});

	it("keeps rows added one after another apart", () => {
		const two = withExits(start, 2);
		const three = withExits(two, 3);
		expect(record(start, two, three).past).toEqual([start, two]);
	});

	it("leaves no step when typing ends where it began", () => {
		const history = record(
			start,
			withService(start, { ref: "1A02" }),
			withService(start, { ref: "1A01" }),
		);
		expect(history.past).toEqual([]);
	});

	it("ignores an edit that changes nothing", () => {
		expect(recordEdit(EMPTY_HISTORY, start, withService(start, {}))).toBe(
			EMPTY_HISTORY,
		);
	});

	it("keeps the last 100 steps", () => {
		const versions = Array.from({ length: 150 }, (_, n) =>
			withExits(start, n + 2),
		);
		const { past } = record(...versions);
		expect(past).toHaveLength(100);
		expect(past.at(-1)).toBe(versions.at(-2));
	});

	it("drops the steps ahead once something new is done", () => {
		const two = withExits(start, 2);
		const undone = defined(stepBack(record(start, two), two), "undo");
		const history = recordEdit(undone.history, start, withExits(start, 3));
		expect(history.future).toEqual([]);
	});
});

describe("stepping", () => {
	it("walks back to the start and forward again through any run of edits", () => {
		fc.assert(
			fc.property(
				fc.array(timetableArb, { minLength: 1, maxLength: 8 }),
				(versions) => {
					const [first] = versions;
					const last = versions.at(-1);
					let history = record(...versions);
					let present = last;
					for (
						let step = present && stepBack(history, present);
						step;
						step = stepBack(history, step.timetable)
					) {
						({ history, timetable: present } = step);
					}
					expect(present).toEqual(first);
					for (
						let step = present && stepForward(history, present);
						step;
						step = stepForward(history, step.timetable)
					) {
						({ history, timetable: present } = step);
					}
					expect(present).toEqual(last);
				},
			),
			{ numRuns: numRuns(100) },
		);
	});
});
