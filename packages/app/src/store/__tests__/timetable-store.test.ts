import {
	createEmptyTimetable,
	entriesOf,
	parseSimTime,
	type Timetable,
} from "@rail-op-sim/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { isSelected } from "#/lib/timetableSelection";
import { useTimetableStore } from "#/store/timetable-store";
import { defined } from "../../lib/__tests__/test-helpers";

/**
 * The store is exercised with no map: the railway half of validation is the
 * shared package's business and is tested there, while what matters here is
 * that every mutator leaves the timetable and its issue list agreeing.
 */

const store = () => useTimetableStore.getState();

const twoServices = (): Timetable => ({
	version: 1,
	startTime: parseSimTime("05:00"),
	services: [
		{
			ref: "1A01",
			train: {
				startSpeedKmh: 0,
				maxSpeedKmh: 120,
				massTonnes: 200,
				brakeForceTonnes: 100,
				powerKw: 2000,
			},
			actions: [
				{
					kind: "startNew",
					time: parseSimTime("05:55"),
					rear: { gx: 0, gy: 0 },
					front: { gx: 1, gy: 0 },
				},
				{
					kind: "finishNewService",
					time: parseSimTime("06:30"),
					nextRef: "2B01",
				},
			],
		},
		{
			ref: "2B01",
			actions: [
				{
					kind: "startNewService",
					time: parseSimTime("06:30"),
					fromRef: "1A01",
				},
				{ kind: "finishRemainHere" },
			],
		},
	],
});

beforeEach(() => {
	useTimetableStore.setState({
		timetable: createEmptyTimetable(),
		selectedServiceRef: null,
		selectedCommentIndex: null,
		selectedActionIndex: null,
		issues: [],
		pendingCellPick: null,
		loadError: null,
	});
});

const codes = () => store().issues.map((i) => i.code);

describe("services", () => {
	it("adds a service, selects it, and gives it an unused headcode", () => {
		const first = store().addService(null);
		const second = store().addService(null);
		expect(first).toBe("1A01");
		expect(second).toBe("1A02");
		expect(store().selectedServiceRef).toBe("1A02");
		expect(store().timetable.services).toHaveLength(2);
	});

	it("reports the new service's faults immediately", () => {
		store().addService(null);
		// An empty service is not a valid one, and the editor should say so
		// before the user has to ask.
		expect(codes()).toContain("no-actions");
	});

	it("removes a service and clears the selection only if it was selected", () => {
		store().replaceTimetable(twoServices(), null);
		store().selectService("2B01");
		store().removeService("1A01", null);
		expect(store().selectedServiceRef).toBe("2B01");

		store().removeService("2B01", null);
		expect(store().selectedServiceRef).toBeNull();
	});

	it("reports the reference a deleted service leaves dangling", () => {
		store().replaceTimetable(twoServices(), null);
		expect(codes()).toEqual([]);
		store().removeService("2B01", null);
		expect(codes()).toContain("unknown-service-ref");
	});

	it("follows a renamed service with the selection", () => {
		store().replaceTimetable(twoServices(), null);
		store().selectService("1A01");
		store().updateService("1A01", { ref: "1A99" }, null);
		expect(store().selectedServiceRef).toBe("1A99");
		expect(store().timetable.services[0]?.ref).toBe("1A99");
	});

	it("refuses to give a service a headcode another one has", () => {
		store().replaceTimetable(twoServices(), null);
		const before = store().timetable;
		store().updateService("1A01", { ref: "2B01" }, null);
		expect(store().timetable).toBe(before);
		expect(store().selectedServiceRef).toBe("1A01");
	});

	describe("loaded with one headcode twice", () => {
		beforeEach(() => {
			const tt = twoServices();
			defined(tt.services[1], "services[1]").ref = "1A01";
			store().replaceTimetable(tt, null);
		});

		it("renames only the first, which tells the two apart", () => {
			store().updateService("1A01", { ref: "1A99" }, null);
			expect(store().timetable.services.map((s) => s.ref)).toEqual([
				"1A99",
				"1A01",
			]);
		});

		it("removes only the one asked for", () => {
			const [first] = store().timetable.services;
			store().removeService("1A01", null, 1);
			expect(store().timetable.services).toEqual([first]);
		});
	});
});

describe("actions", () => {
	it("appends by default and inserts at an index when given one", () => {
		store().replaceTimetable(twoServices(), null);
		store().addAction(
			"1A01",
			{ kind: "changeDirection", time: parseSimTime("06:00") },
			null,
			1,
		);
		expect(store().timetable.services[0]?.actions.map((a) => a.kind)).toEqual([
			"startNew",
			"changeDirection",
			"finishNewService",
		]);
	});

	it("updates one action and leaves the rest alone", () => {
		store().replaceTimetable(twoServices(), null);
		store().updateAction(
			"1A01",
			0,
			{
				kind: "startNew",
				time: parseSimTime("04:00"),
				rear: { gx: 0, gy: 0 },
				front: { gx: 1, gy: 0 },
			},
			null,
		);
		// 04:00 is before the timetable's own 05:00 start.
		expect(codes()).toContain("start-before-timetable");
		expect(store().timetable.services[1]?.actions).toHaveLength(2);
	});

	it("marks an action as a warning in one undo step", () => {
		store().replaceTimetable(twoServices(), null);
		const before = defined(store().timetable.services[0]?.actions[1], "action");
		store().updateAction("1A01", 1, { ...before, warning: true }, null);
		expect(store().timetable.services[0]?.actions[1]?.warning).toBe(true);
		store().undo(null);
		expect(store().timetable.services[0]?.actions[1]).toEqual(before);
	});

	it("reorders actions and keeps the moved one selected", () => {
		store().replaceTimetable(twoServices(), null);
		store().selectAction(0);
		store().moveAction("1A01", 0, 1, null);
		expect(store().timetable.services[0]?.actions.map((a) => a.kind)).toEqual([
			"finishNewService",
			"startNew",
		]);
		expect(store().selectedActionIndex).toBe(1);
		// The service now finishes before it starts, which is exactly what the
		// flat action list exists to be able to report.
		expect(codes()).toContain("no-start");
	});

	it("refuses a move from outside the list rather than duplicating a row", () => {
		store().replaceTimetable(twoServices(), null);
		store().moveAction("1A01", 5, 0, null);
		expect(store().timetable.services[0]?.actions.map((a) => a.kind)).toEqual([
			"startNew",
			"finishNewService",
		]);
	});

	it("clamps a move past the end to the last row", () => {
		store().replaceTimetable(twoServices(), null);
		store().moveAction("1A01", 0, 9, null);
		expect(store().timetable.services[0]?.actions.map((a) => a.kind)).toEqual([
			"finishNewService",
			"startNew",
		]);
	});

	it("removes an action and drops a selection pointing at it", () => {
		store().replaceTimetable(twoServices(), null);
		store().selectAction(1);
		store().removeAction("1A01", 1, null);
		expect(store().selectedActionIndex).toBeNull();
		expect(codes()).toContain("no-finish");
	});
});

describe("cutting, copying, pasting and moving services", () => {
	const refs = () => store().timetable.services.map((s) => s.ref);
	const selected = () => store().selectedServiceRef;

	beforeEach(() => {
		useTimetableStore.setState({ copiedEntry: null });
		const two = twoServices();
		store().replaceTimetable(
			{ ...two, services: [...two.services, { ref: "3C01", actions: [] }] },
			null,
		);
	});

	it("pastes below the selected service, again and again", () => {
		store().copyEntry();
		store().pasteEntry(null);
		expect(selected()).toBe("1A02");
		store().pasteEntry(null);
		expect(selected()).toBe("1A03");
		expect(refs()).toEqual(["1A01", "1A02", "1A03", "2B01", "3C01"]);
		const [original, copy] = store().timetable.services;
		expect(copy).toEqual({ ...original, ref: "1A02" });
	});

	it("pastes at the end with nothing selected", () => {
		store().copyEntry();
		store().selectService(null);
		store().pasteEntry(null);
		expect(refs()).toEqual(["1A01", "2B01", "3C01", "1A02"]);
	});

	it.each(["2B01", "3C01"])("puts back a cut %s", (ref) => {
		const before = store().timetable;
		store().selectService(ref);
		store().cutEntry(null);
		expect(refs()).not.toContain(ref);
		store().pasteEntry(null);
		expect(store().timetable).toEqual(before);
		expect(selected()).toBe(ref);
	});

	it("selects the new first service after cutting the first, and nothing after the last", () => {
		store().cutEntry(null);
		expect(selected()).toBe("2B01");
		store().cutEntry(null);
		store().cutEntry(null);
		expect(refs()).toEqual([]);
		expect(selected()).toBeNull();
	});

	it("does nothing without a service to act on", () => {
		const { timetable, history } = store();
		store().pasteEntry(null);
		store().moveEntry(-1, null);
		store().selectService(null);
		store().cutEntry(null);
		store().copyEntry();
		store().moveEntry(1, null);
		expect(store().timetable).toBe(timetable);
		expect(store().history).toBe(history);
		expect(store().copiedEntry).toBeNull();
	});

	it("keeps the copied service through edits, undo and a load", () => {
		store().copyEntry();
		const copied = store().copiedEntry;
		store().updateService("1A01", { description: "Changed" }, null);
		store().undo(null);
		store().replaceTimetable(createEmptyTimetable(), null);
		expect(store().copiedEntry).toBe(copied);
		store().pasteEntry(null);
		expect(refs()).toEqual(["1A01"]);
	});

	it.each([
		["up", -1, ["2B01", "1A01", "3C01"]],
		["down", 1, ["1A01", "3C01", "2B01"]],
	] as const)(
		"keeps a service moved %s selected through undo and redo",
		(_, direction, after) => {
			store().selectService("2B01");
			store().selectAction(1);
			store().moveEntry(direction, null);
			expect(refs()).toEqual(after);
			store().undo(null);
			expect(refs()).toEqual(["1A01", "2B01", "3C01"]);
			expect(selected()).toBe("2B01");
			store().redo(null);
			expect(refs()).toEqual(after);
			expect(selected()).toBe("2B01");
			expect(store().selectedActionIndex).toBe(1);
		},
	);

	it.each([
		["1A01", "2B01"],
		["2B01", "1A01"],
		["3C01", "2B01"],
	])("undoes and redoes a cut of %s", (ref, neighbour) => {
		store().selectService(ref);
		store().cutEntry(null);
		expect(selected()).toBe(neighbour);
		store().selectAction(0);
		store().undo(null);
		expect(refs()).toEqual(["1A01", "2B01", "3C01"]);
		expect(selected()).toBe(ref);
		expect(store().selectedActionIndex).toBeNull();
		store().redo(null);
		expect(selected()).toBe(neighbour);
	});

	it("undoes and redoes a paste", () => {
		store().selectService("2B01");
		store().copyEntry();
		store().pasteEntry(null);
		store().undo(null);
		expect(refs()).toEqual(["1A01", "2B01", "3C01"]);
		expect(selected()).toBe("2B01");
		store().redo(null);
		expect(refs()).toEqual(["1A01", "2B01", "2B02", "3C01"]);
		expect(selected()).toBe("2B02");
	});

	it("still goes to an edit made in another service", () => {
		store().updateService("2B01", { description: "Changed" }, null);
		store().undo(null);
		expect(selected()).toBe("2B01");
	});
});

describe("comments in the list", () => {
	const entries = (): string[] =>
		entriesOf(store().timetable).map((entry) =>
			entry.kind === "service" ? entry.service.ref : `*${entry.text}`,
		);
	const selected = () => {
		const chosen = entriesOf(store().timetable).filter((entry) =>
			isSelected(entry, store()),
		);
		return chosen.map((entry) =>
			entry.kind === "service" ? entry.service.ref : `*${entry.text}`,
		);
	};
	const steps = () => store().history.past.length;
	const START = ["*Up", "1A01", "*Down", "2B01", "3C01"];

	beforeEach(() => {
		useTimetableStore.setState({ copiedEntry: null });
		store().replaceTimetable(
			{
				...createEmptyTimetable(),
				services: ["1A01", "2B01", "3C01"].map((ref) => ({ ref, actions: [] })),
				comments: [
					{ text: "Up", above: 0 },
					{ text: "Down", above: 1 },
				],
			},
			null,
		);
	});

	/** why: every list operation must be one step that undo takes back whole and redo repeats. */
	const expectOneStep = (after: string[], chosen: string[]) => {
		expect(entries()).toEqual(after);
		expect(selected()).toEqual(chosen);
		expect(steps()).toBe(1);
		store().undo(null);
		expect(entries()).toEqual(START);
		store().redo(null);
		expect(entries()).toEqual(after);
	};

	it("keeps a heading when the first service below it is deleted", () => {
		store().removeService("2B01", null);
		expectOneStep(["*Up", "1A01", "*Down", "3C01"], ["1A01"]);
	});

	it("adds a service after the last comment", () => {
		store().removeService("3C01", null);
		store().removeService("2B01", null);
		store().addService(null, "9Z99");
		expect(entries()).toEqual(["*Up", "1A01", "*Down", "9Z99"]);
	});

	it("pastes a service directly below the selected one, before a heading", () => {
		store().copyEntry();
		store().pasteEntry(null);
		expectOneStep(["*Up", "1A01", "1A02", "*Down", "2B01", "3C01"], ["1A02"]);
		expect(selected()).toEqual(["1A02"]);
	});

	it("moves a service past a heading, one undo step each time", () => {
		store().selectService("2B01");
		store().moveEntry(-1, null);
		expect(entries()).toEqual(["*Up", "1A01", "2B01", "*Down", "3C01"]);
		store().moveEntry(1, null);
		expect(entries()).toEqual(START);
		expect(steps()).toBe(2);
		store().undo(null);
		expect(entries()).toEqual(["*Up", "1A01", "2B01", "*Down", "3C01"]);
		expect(selected()).toEqual(["2B01"]);
		store().undo(null);
		expect(entries()).toEqual(START);
		expect(selected()).toEqual(["2B01"]);
	});

	it("moves a heading past services and other headings, and keeps it selected", () => {
		store().selectComment(1);
		store().moveEntry(-1, null);
		store().moveEntry(-1, null);
		expect(entries()).toEqual(["*Down", "*Up", "1A01", "2B01", "3C01"]);
		expect(selected()).toEqual(["*Down"]);
		expect(steps()).toBe(2);
		store().undo(null);
		expect(selected()).toEqual(["*Down"]);
		store().undo(null);
		expect(entries()).toEqual(START);
		expect(selected()).toEqual(["*Down"]);
		store().redo(null);
		store().redo(null);
		expect(selected()).toEqual(["*Down"]);
	});

	it("puts a cut heading back in its place", () => {
		store().selectComment(1);
		store().cutEntry(null);
		expect(selected()).toEqual(["1A01"]);
		store().pasteEntry(null);
		expect(entries()).toEqual(START);
		expect(selected()).toEqual(["*Down"]);
		store().undo(null);
		expect(selected()).toEqual(["1A01"]);
		store().undo(null);
		expect(selected()).toEqual(["*Down"]);
	});

	it("puts back a service cut from directly below a heading", () => {
		store().selectService("2B01");
		store().cutEntry(null);
		expect(selected()).toEqual(["*Down"]);
		store().pasteEntry(null);
		expect(entries()).toEqual(START);
	});

	it("copies a heading as it is, any number of times", () => {
		store().selectComment(0);
		store().copyEntry();
		store().selectService("3C01");
		store().pasteEntry(null);
		store().pasteEntry(null);
		expect(entries()).toEqual([...START, "*Up", "*Up"]);
		expect(store().selectedCommentIndex).toBe(3);
		expect(store().selectedServiceRef).toBeNull();
	});

	it("adds a comment below the selected entry, or at the end", () => {
		store().addComment(null);
		expectOneStep(["*Up", "1A01", "*", "*Down", "2B01", "3C01"], ["*"]);
		store().selectService(null);
		store().addComment(null);
		expect(entries().at(-1)).toBe("*");
	});

	it("takes typing in one comment as one step, apart from adding it", () => {
		store().addComment(null);
		for (const text of ["N", "Ne", "New"]) store().updateComment(1, text, null);
		expect(selected()).toEqual(["*New"]);
		expect(steps()).toBe(2);
		store().selectService("3C01");
		store().undo(null);
		expect(selected()).toEqual(["*"]);
		store().redo(null);
		expect(selected()).toEqual(["*New"]);
	});

	it("does not join typing to a move of the same comment", () => {
		store().selectComment(1);
		store().updateComment(1, "Down trains", null);
		store().moveEntry(1, null);
		store().updateComment(1, "Down", null);
		expect(steps()).toBe(3);
	});

	it.each([
		["the one selected", 1, 1, []],
		["one before it", 1, 0, ["*Down"]],
		["one after it", 0, 1, ["*Up"]],
	])("deletes a comment: %s", (_, chosen, at, left) => {
		store().selectComment(chosen);
		store().removeComment(at, null);
		expect(selected()).toEqual(left);
		expect(store().timetable.comments).toHaveLength(1);
		store().undo(null);
		expect(entries()).toEqual(START);
	});

	it("leaves no field behind with the last comment", () => {
		store().removeComment(1, null);
		store().removeComment(0, null);
		expect(store().timetable).not.toHaveProperty("comments");
	});

	it("stores comments first when a sorted order is kept", () => {
		store().selectComment(1);
		store().setServiceOrder("reference");
		store().keepServiceOrder(null);
		expectOneStep(["*Up", "*Down", "1A01", "2B01", "3C01"], ["*Down"]);
	});

	it("clears the comment when a service is selected, or a file is loaded", () => {
		store().selectComment(0);
		store().selectService("2B01");
		expect(selected()).toEqual(["2B01"]);
		store().selectComment(0);
		store().replaceTimetable(twoServices(), null);
		expect(store().selectedCommentIndex).toBeNull();
	});
});

describe("sorting the list", () => {
	const refs = () => store().timetable.services.map((s) => s.ref);

	beforeEach(() => {
		store().replaceTimetable(
			{
				...createEmptyTimetable(),
				services: ["3C01", "1A01", "2B01"].map((ref) => ({ ref, actions: [] })),
			},
			null,
		);
	});

	it("leaves the timetable and its history alone", () => {
		const { timetable, history } = store();
		store().setServiceOrder("reference");
		expect(store().timetable).toBe(timetable);
		expect(store().history).toBe(history);
	});

	it("keeps the order shown in one undo step, with the same service selected", () => {
		store().selectService("2B01");
		store().setServiceOrder("reference");
		store().keepServiceOrder(null);
		expect(refs()).toEqual(["1A01", "2B01", "3C01"]);
		expect(store().serviceOrder).toBe("timetable");
		expect(store().history.past).toHaveLength(1);
		store().undo(null);
		expect(refs()).toEqual(["3C01", "1A01", "2B01"]);
		expect(store().selectedServiceRef).toBe("2B01");
		store().redo(null);
		expect(refs()).toEqual(["1A01", "2B01", "3C01"]);
		expect(store().selectedServiceRef).toBe("2B01");
	});

	it("puts a cut service back in its stored place", () => {
		store().setServiceOrder("reference");
		store().selectService("2B01");
		store().cutEntry(null);
		store().pasteEntry(null);
		expect(refs()).toEqual(["3C01", "1A01", "2B01"]);
	});

	it("goes back to timetable order on a load", () => {
		store().setServiceOrder("time");
		store().replaceTimetable(createEmptyTimetable(), null);
		expect(store().serviceOrder).toBe("timetable");
	});
});

describe("undo and redo", () => {
	const kinds = () => store().timetable.services[0]?.actions.map((a) => a.kind);

	beforeEach(() => store().replaceTimetable(twoServices(), null));

	it("brings back a deleted service, shows it, and re-checks the timetable", () => {
		const before = store().timetable;
		store().selectService("1A01");
		store().removeService("2B01", null);
		expect(codes()).toContain("unknown-service-ref");

		store().undo(null);
		expect(store().timetable).toBe(before);
		expect(codes()).toEqual([]);
		expect(store().selectedServiceRef).toBe("2B01");

		store().redo(null);
		expect(store().timetable.services).toHaveLength(1);
		expect(store().selectedServiceRef).toBe("1A01");
	});

	it("keeps the service on screen when the step removes another", () => {
		store().addService(null);
		store().selectService("2B01");
		store().selectAction(1);
		store().undo(null);
		expect(store().timetable.services).toHaveLength(2);
		expect(store().selectedServiceRef).toBe("2B01");
		expect(store().selectedActionIndex).toBe(1);
	});

	it("follows a headcode back to what it was", () => {
		store().updateService("1A01", { ref: "1A99" }, null);
		store().undo(null);
		expect(store().selectedServiceRef).toBe("1A01");
	});

	it("follows a moved action back to its place", () => {
		store().selectAction(0);
		store().moveAction("1A01", 0, 1, null);
		store().undo(null);
		expect(kinds()).toEqual(["startNew", "finishNewService"]);
		expect(store().selectedActionIndex).toBe(0);
	});

	it("takes away an added action and the train that came with it together", () => {
		store().addService(null, "3C01");
		store().addAction(
			"3C01",
			{
				kind: "startNew",
				time: parseSimTime("08:00"),
				rear: { gx: 0, gy: 0 },
				front: { gx: 1, gy: 0 },
			},
			null,
		);
		expect(store().timetable.services[2]?.train).toBeDefined();
		store().undo(null);
		expect(store().timetable.services[2]).toEqual({ ref: "3C01", actions: [] });
	});

	it("drops a map pick, whose action may have gone", () => {
		store().setTitle("Weekday", null);
		store().beginCellPick({
			serviceRef: "1A01",
			actionIndex: 0,
			field: "rear",
		});
		store().undo(null);
		expect(store().pendingCellPick).toBeNull();
	});

	it("forgets the steps of the timetable a load replaces", () => {
		store().setTitle("Weekday", null);
		store().undo(null);
		store().replaceTimetable(twoServices(), null);
		const loaded = store().timetable;
		store().undo(null);
		store().redo(null);
		expect(store().timetable).toBe(loaded);
	});
});

describe("shifting a service", () => {
	const startOf2B01 = () => {
		const start = store().timetable.services[1]?.actions[0];
		return start?.kind === "startNewService" ? start.time : null;
	};
	const steps = () => store().history.past.length;

	beforeEach(() => store().replaceTimetable(twoServices(), null));

	it("moves only that service, and reports the link that no longer matches", () => {
		const linked = store().timetable.services[0];
		expect(store().shiftService("2B01", 300, null)).toBeNull();
		expect(startOf2B01()).toBe(parseSimTime("06:35"));
		expect(store().timetable.services[0]).toBe(linked);
		expect(codes()).not.toEqual([]);
	});

	it("makes each shift its own undo step, even with a single time", () => {
		store().shiftService("2B01", 60, null);
		store().shiftService("2B01", 60, null);
		expect(steps()).toBe(2);
		store().undo(null);
		expect(startOf2B01()).toBe(parseSimTime("06:31"));
		store().undo(null);
		expect(startOf2B01()).toBe(parseSimTime("06:30"));
	});

	it("does not join the typing before or after it", () => {
		const type = (time: string) =>
			store().updateAction(
				"2B01",
				0,
				{ kind: "startNewService", time: parseSimTime(time), fromRef: "1A01" },
				null,
			);
		type("06:40");
		store().shiftService("2B01", 60, null);
		type("06:50");
		expect(steps()).toBe(3);
		store().undo(null);
		expect(startOf2B01()).toBe(parseSimTime("06:41"));
		store().undo(null);
		expect(startOf2B01()).toBe(parseSimTime("06:40"));
	});

	it("changes nothing when refused, and says which time stopped it", () => {
		const { timetable, history } = store();
		expect(store().shiftService("1A01", -6 * 3600, null)).toBe(
			parseSimTime("05:55"),
		);
		expect(store().timetable).toBe(timetable);
		expect(store().history).toBe(history);
	});
});

describe("the timetable as a whole", () => {
	it("re-validates when the start time moves past a service", () => {
		store().replaceTimetable(twoServices(), null);
		expect(codes()).toEqual([]);
		store().setStartTime(parseSimTime("07:00"), null);
		expect(codes()).toContain("start-before-timetable");
	});

	it("selects the first service of a loaded timetable and clears any pick", () => {
		store().beginCellPick({
			serviceRef: "1A01",
			actionIndex: 0,
			field: "rear",
		});
		store().replaceTimetable(twoServices(), null);
		expect(store().selectedServiceRef).toBe("1A01");
		expect(store().pendingCellPick).toBeNull();
		expect(store().issues).toEqual([]);
	});

	it("revalidate re-checks without touching the timetable", () => {
		store().replaceTimetable(twoServices(), null);
		const before = store().timetable;
		store().revalidate(null);
		expect(store().timetable).toBe(before);
	});
});

describe("picking a cell on the map", () => {
	beforeEach(() => {
		store().replaceTimetable(twoServices(), null);
	});

	it("fills the field the pick names", () => {
		store().beginCellPick({
			serviceRef: "1A01",
			actionIndex: 0,
			field: "front",
		});
		store().completeCellPick({ gx: 4, gy: 2 }, null);

		const action = defined(store().timetable.services[0]?.actions[0], "action");
		if (action.kind !== "startNew") throw new Error("wrong kind");
		expect(action.front).toEqual({ gx: 4, gy: 2 });
		expect(action.rear).toEqual({ gx: 0, gy: 0 });
		expect(store().pendingCellPick).toBeNull();
	});

	it("appends an exit when the pick points past the end of the list", () => {
		store().updateAction(
			"2B01",
			1,
			{ kind: "finishExit", time: parseSimTime("06:40"), exits: [] },
			null,
		);
		store().beginCellPick({
			serviceRef: "2B01",
			actionIndex: 1,
			field: "exit",
		});
		store().completeCellPick({ gx: 5, gy: 0 }, null);

		const action = defined(store().timetable.services[1]?.actions[1], "action");
		if (action.kind !== "finishExit") throw new Error("wrong kind");
		expect(action.exits).toEqual([{ gx: 5, gy: 0 }]);
	});

	it("replaces the exit a pick names by index", () => {
		store().updateAction(
			"2B01",
			1,
			{
				kind: "finishExit",
				time: parseSimTime("06:40"),
				exits: [
					{ gx: 1, gy: 1 },
					{ gx: 2, gy: 2 },
				],
			},
			null,
		);
		store().beginCellPick({
			serviceRef: "2B01",
			actionIndex: 1,
			field: "exit",
			exitIndex: 0,
		});
		store().completeCellPick({ gx: 9, gy: 9 }, null);

		const action = defined(store().timetable.services[1]?.actions[1], "action");
		if (action.kind !== "finishExit") throw new Error("wrong kind");
		expect(action.exits).toEqual([
			{ gx: 9, gy: 9 },
			{ gx: 2, gy: 2 },
		]);
	});

	it("leaves an action of the wrong kind untouched", () => {
		// The action changed under the gesture; writing a `rear` onto a finish
		// would be worse than doing nothing.
		store().beginCellPick({
			serviceRef: "1A01",
			actionIndex: 1,
			field: "rear",
		});
		store().completeCellPick({ gx: 3, gy: 3 }, null);
		expect(store().timetable.services[0]?.actions[1]).toEqual({
			kind: "finishNewService",
			time: parseSimTime("06:30"),
			nextRef: "2B01",
		});
	});

	it("does nothing when no pick is armed", () => {
		const before = store().timetable;
		store().completeCellPick({ gx: 1, gy: 1 }, null);
		expect(store().timetable).toBe(before);
	});
});

describe("what is selected, and picked for, after an edit", () => {
	const time = parseSimTime("06:10");
	const pick = { serviceRef: "1A01", actionIndex: 0, field: "rear" } as const;

	beforeEach(() => {
		store().replaceTimetable(twoServices(), null);
		store().addAction("1A01", { kind: "changeDirection", time }, null, 1);
	});

	it("stays with the chosen action when one before it goes or comes", () => {
		store().selectService("1A01", 2);
		store().removeAction("1A01", 1, null);
		expect(store().selectedActionIndex).toBe(1);
		store().addAction("1A01", { kind: "changeDirection", time }, null, 0);
		expect(store().selectedActionIndex).toBe(2);
		store().moveAction("1A01", 0, 99, null);
		expect(store().selectedActionIndex).toBe(1);
		store().removeAction("1A01", 1, null);
		expect(store().selectedActionIndex).toBeNull();
	});

	it("keeps a pick through an edit elsewhere, and moves it with its action", () => {
		store().beginCellPick(pick);
		store().setTitle("Weekday", null);
		expect(store().pendingCellPick).toEqual(pick);
		store().moveAction("1A01", 0, 1, null);
		expect(store().pendingCellPick).toEqual({ ...pick, actionIndex: 1 });
	});

	it.each([
		["its service is deleted", () => store().removeService("1A01", null)],
		[
			"its service is renamed",
			() => store().updateService("1A01", { ref: "1A09" }, null),
		],
		["its action is removed", () => store().removeAction("1A01", 0, null)],
		[
			"its action changes kind",
			() =>
				store().updateAction(
					"1A01",
					0,
					{ kind: "startNewService", time, fromRef: "2B01" },
					null,
				),
		],
	])("drops a pick when %s", (_, edit) => {
		store().beginCellPick(pick);
		edit();
		expect(store().pendingCellPick).toBeNull();
	});

	it("ignores a service that is gone, and an action past the end", () => {
		store().selectService("2B01", 1);
		store().selectService("9Z99", 0);
		expect(store()).toMatchObject({
			selectedServiceRef: "2B01",
			selectedActionIndex: 1,
		});
		store().selectService("2B01", 7);
		expect(store().selectedActionIndex).toBeNull();
	});
});

it("goes to the entry above when a new empty comment is undone, not to another empty one", () => {
	store().replaceTimetable(
		{ ...twoServices(), comments: [{ text: "", above: 0 }] },
		null,
	);
	store().selectService("2B01");
	store().addComment(null);
	expect(store().selectedCommentIndex).toBe(1);
	store().undo(null);
	expect(store()).toMatchObject({
		selectedServiceRef: "2B01",
		selectedCommentIndex: null,
	});
});
