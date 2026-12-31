// @vitest-environment jsdom

import {
	createEmptyTimetable,
	parseSimTime,
	type Timetable,
	validateTimetable,
} from "@rail-op-sim/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimetableEditor } from "#/components/sim/timetable/TimetableEditor";
import { useTimetableStore } from "#/store/timetable-store";
import { defined } from "../../../../lib/__tests__/test-helpers";

/**
 * Rendered with no placement controller, so there is no map: what matters here
 * is that the panels show the store and send edits back to it.
 */

const store = () => useTimetableStore.getState();

const timetable = (): Timetable => ({
	version: 1,
	title: "Weekday",
	startTime: parseSimTime("05:00"),
	services: [
		{
			ref: "1A01",
			description: "Ashfield to Barton",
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
					time: parseSimTime("06:00"),
					rear: { gx: 0, gy: 0 },
					front: { gx: 1, gy: 0 },
				},
				{
					kind: "stop",
					location: "Ashfield",
					depart: parseSimTime("06:01"),
				},
				{
					kind: "pass",
					time: parseSimTime("06:10"),
					location: "Barton",
				},
				{ kind: "finishRemainHere" },
			],
		},
		{
			ref: "2B01",
			actions: [
				{
					kind: "startNewService",
					time: parseSimTime("07:00"),
					fromRef: "9Z99",
				},
				{ kind: "finishRemainHere" },
			],
		},
		{ ref: "3C01", actions: [] },
	],
});

function seed(tt: Timetable, selected: string | null = null) {
	useTimetableStore.setState({
		timetable: tt,
		issues: validateTimetable(tt),
		selectedServiceRef: selected,
		selectedCommentIndex: null,
		selectedActionIndex: null,
		pendingCellPick: null,
		loadError: null,
		serviceOrder: "timetable",
	});
}

beforeEach(() => seed(timetable()));
afterEach(cleanup);

describe("undo and redo", () => {
	const button = (name: string) =>
		screen.getByRole<HTMLButtonElement>("button", { name });
	const description = () =>
		screen.getByLabelText<HTMLInputElement>("Description");
	const type = (value: string) =>
		fireEvent.change(description(), { target: { value } });

	beforeEach(() => store().replaceTimetable(timetable(), null));

	it("takes back one visit to a field at a time, not one keystroke", () => {
		render(<TimetableEditor />);
		const before = description().value;
		expect(button("Undo").disabled).toBe(true);

		type("L");
		type("Lo");
		fireEvent.blur(description());
		type("Loc");
		type("Local");

		fireEvent.click(button("Undo"));
		expect(description().value).toBe("Lo");
		fireEvent.click(button("Undo"));
		expect(description().value).toBe(before);
		expect(button("Undo").disabled).toBe(true);

		fireEvent.click(button("Redo"));
		fireEvent.click(button("Redo"));
		expect(description().value).toBe("Local");
		expect(button("Redo").disabled).toBe(true);
	});
});

describe("TimetableEditor service list", () => {
	it("summarises each service by its time and its first and last location", () => {
		render(<TimetableEditor />);
		const first = screen.getByRole("button", { name: /^1A01/ });
		expect(first.textContent).toContain("06:00 Ashfield → Barton");
		// No locations: falls back to the description, or a dash without one.
		expect(screen.getByRole("button", { name: /^2B01/ }).textContent).toContain(
			"07:00 —",
		);
	});

	it("counts each service's errors beside it", () => {
		render(<TimetableEditor />);
		const errorsOf = (ref: string) =>
			store().issues.filter(
				(i) => i.serviceRef === ref && i.severity === "error",
			).length;
		const badgeOf = (name: RegExp) =>
			screen
				.getByRole("button", { name })
				.parentElement?.querySelector('[title*="problem"]')?.textContent;
		// 2B01 takes over from a service that does not exist.
		expect(errorsOf("2B01")).toBeGreaterThan(0);
		expect(badgeOf(/^2B01/)).toBe(String(errorsOf("2B01")));
		expect(badgeOf(/^1A01/) ?? "0").toBe(String(errorsOf("1A01")));
	});

	it("selects, adds and deletes services through the store", () => {
		render(<TimetableEditor />);
		fireEvent.click(screen.getByRole("button", { name: /^2B01/ }));
		expect(store().selectedServiceRef).toBe("2B01");

		fireEvent.click(screen.getByRole("button", { name: /Add a service/ }));
		expect(store().timetable.services).toHaveLength(4);

		fireEvent.click(screen.getByRole("button", { name: "Delete 3C01" }));
		expect(store().timetable.services.map((s) => s.ref)).not.toContain("3C01");
	});

	it("cuts, copies, pastes and moves from the buttons, which rest when they cannot act", () => {
		useTimetableStore.setState({ copiedEntry: null });
		render(<TimetableEditor />);
		const button = (name: string) =>
			screen.getByRole<HTMLButtonElement>("button", { name });
		const refs = () => store().timetable.services.map((s) => s.ref);
		for (const name of ["Cut", "Copy", "Paste"]) {
			expect(button(`${name} service`).disabled).toBe(true);
		}
		act(() => store().selectService("1A01"));
		expect(button("Move service up").disabled).toBe(true);
		fireEvent.click(button("Move service down"));
		expect(refs()).toEqual(["2B01", "1A01", "3C01"]);
		fireEvent.click(button("Move service up"));
		fireEvent.click(button("Copy service"));
		fireEvent.click(button("Paste service"));
		expect(refs()).toEqual(["1A01", "1A02", "2B01", "3C01"]);
		fireEvent.click(button("Cut service"));
		expect(refs()).toEqual(["1A01", "2B01", "3C01"]);
	});

	it("scrolls the selected service and action into view", () => {
		const scroll = vi.fn();
		Element.prototype.scrollIntoView = scroll;
		seed(timetable(), "2B01");
		render(<TimetableEditor />);
		expect(scroll).toHaveBeenCalledWith({ block: "nearest" });

		scroll.mockClear();
		act(() => store().selectService("1A01"));
		expect(scroll).toHaveBeenCalledWith({ block: "nearest" });

		scroll.mockClear();
		act(() => store().selectAction(1));
		expect(scroll).toHaveBeenCalledWith({ block: "nearest" });

		scroll.mockClear();
		act(() => store().moveAction("1A01", 1, 0, null));
		expect(store().selectedActionIndex).toBe(0);
		expect(scroll).toHaveBeenCalledWith({ block: "nearest" });

		act(() => store().selectAction(null));
		scroll.mockClear();
		act(() => store().moveEntry(1, null));
		expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
	});

	describe("comments", () => {
		const button = (name: string | RegExp) =>
			screen.getByRole<HTMLButtonElement>("button", { name });
		const field = () => screen.getByLabelText<HTMLInputElement>("Comment");
		const comments = () => store().timetable.comments;

		beforeEach(() => {
			Element.prototype.scrollIntoView = () => {};
			useTimetableStore.setState({ copiedEntry: null });
			seed({
				...timetable(),
				comments: [{ text: "Down trains", above: 1 }],
			});
			render(<TimetableEditor />);
		});

		it("adds one below the selected service and edits it", () => {
			fireEvent.click(button(/^2B01/));
			fireEvent.click(button("Add a comment"));
			expect(field().value).toBe("");
			expect(button("(empty comment)").getAttribute("aria-current")).toBe(
				"true",
			);
			for (const value of ["U", "Up"]) {
				fireEvent.change(field(), { target: { value } });
			}
			expect(button("Up")).toBeTruthy();
			expect(comments()).toEqual([
				{ text: "Down trains", above: 1 },
				{ text: "Up", above: 2 },
			]);
			fireEvent.click(button("Undo"));
			expect(field().value).toBe("");
			fireEvent.click(button("Undo"));
			expect(comments()).toHaveLength(1);
		});

		it("shows a comment or a service, never both", () => {
			fireEvent.click(button("Down trains"));
			expect(field().value).toBe("Down trains");
			expect(screen.queryByLabelText("Description")).toBeNull();
			fireEvent.click(button(/^2B01/));
			expect(screen.queryByLabelText("Comment")).toBeNull();
			expect(screen.getByLabelText("Description")).toBeTruthy();
		});

		it("copies, moves, cuts and deletes one from the same buttons", () => {
			fireEvent.click(button("Down trains"));
			fireEvent.click(button("Copy comment"));
			fireEvent.click(button("Move comment up"));
			expect(comments()).toEqual([{ text: "Down trains", above: 0 }]);
			expect(button("Move comment up").disabled).toBe(true);
			fireEvent.click(button("Cut comment"));
			expect(comments()).toBeUndefined();
			fireEvent.click(button("Paste comment"));
			fireEvent.click(button("Delete comment Down trains"));
			expect(comments()).toBeUndefined();
		});

		it("lets the last service move past a heading below it", () => {
			act(() => {
				const tt = store().timetable;
				seed({ ...tt, comments: [{ text: "End", above: 3 }] }, "3C01");
			});
			fireEvent.click(button("Move service down"));
			expect(comments()).toEqual([{ text: "End", above: 2 }]);
			expect(button("Move service down").disabled).toBe(true);
		});

		it("shows comments first in a sorted list", () => {
			act(() => store().setServiceOrder("time"));
			const rows = screen
				.getAllByRole("button", { name: /^Delete / })
				.map((b) => b.getAttribute("aria-label"));
			expect(rows[0]).toBe("Delete comment Down trains");
		});
	});

	describe("sorted", () => {
		const shown = () =>
			screen
				.getAllByRole("button", { name: /^Delete / })
				.map((b) => b.getAttribute("aria-label")?.replace("Delete ", ""));
		const stored = () => store().timetable.services.map((s) => s.ref);
		const sortBy = (name: string) => {
			fireEvent.click(
				screen.getByRole("combobox", { name: "Order of services" }),
			);
			fireEvent.click(screen.getByRole("option", { name }));
		};

		beforeEach(() => {
			Element.prototype.scrollIntoView = () => {};
			const tt = timetable();
			seed({ ...tt, services: [...tt.services].reverse() }, "2B01");
			render(<TimetableEditor />);
		});

		it("changes only what is shown until the order is kept", () => {
			expect(screen.queryByText("Keep this order")).toBeNull();
			sortBy("By time");
			expect(shown()).toEqual(["1A01", "2B01", "3C01"]);
			expect(stored()).toEqual(["3C01", "2B01", "1A01"]);

			const up = screen.getByRole<HTMLButtonElement>("button", {
				name: "Move service up",
			});
			expect(up.disabled).toBe(true);
			expect(up.title).toBe("Services can only be moved in timetable order");

			fireEvent.click(screen.getByRole("button", { name: "Keep this order" }));
			expect(stored()).toEqual(["1A01", "2B01", "3C01"]);
			expect(screen.queryByText("Keep this order")).toBeNull();
			expect(up.disabled).toBe(false);
		});

		it("deletes the service in the row, not the one stored at that number", () => {
			sortBy("By reference");
			fireEvent.click(screen.getByRole("button", { name: "Delete 1A01" }));
			expect(stored()).toEqual(["3C01", "2B01"]);
		});

		it("scrolls to where the selected service is shown", () => {
			const scroll = vi.fn();
			act(() => store().selectService("1A01"));
			Element.prototype.scrollIntoView = scroll;
			sortBy("By reference");
			expect(scroll.mock.contexts).toContain(
				screen.getByRole("button", { name: /^1A01/ }).parentElement,
			);
		});
	});

	it("prompts for a first service on an empty timetable", () => {
		seed(createEmptyTimetable());
		render(<TimetableEditor />);
		expect(
			screen.getByText("No services yet. Add one to begin."),
		).toBeDefined();
	});

	it("shows a failed load until it is dismissed", () => {
		useTimetableStore.setState({ loadError: "That file is not a timetable." });
		render(<TimetableEditor />);
		expect(screen.getByRole("alert").textContent).toContain(
			"That file is not a timetable.",
		);
		fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
		expect(store().loadError).toBeNull();
	});
});

describe("TimetableEditor service detail", () => {
	it("edits the timetable's title and the selected service's identity", () => {
		seed(timetable(), "1A01");
		render(<TimetableEditor />);
		fireEvent.change(screen.getByLabelText("Timetable"), {
			target: { value: "Saturday" },
		});
		expect(store().timetable.title).toBe("Saturday");

		fireEvent.change(screen.getByLabelText("Description"), {
			target: { value: "Ashfield to Coton" },
		});
		expect(store().timetable.services[0]?.description).toBe(
			"Ashfield to Coton",
		);
	});

	describe("typing a headcode through one another service has", () => {
		const refs = () => store().timetable.services.map((s) => s.ref);
		const type = (value: string) =>
			fireEvent.change(screen.getByLabelText("Headcode"), {
				target: { value },
			});

		beforeEach(() => {
			const tt = timetable();
			defined(tt.services[1], "services[1]").ref = "1A02";
			seed(tt, "1A01");
			render(<TimetableEditor />);
			fireEvent.focus(screen.getByLabelText("Headcode"));
		});

		it("flags it, and renames only the service being edited", () => {
			type("1A0");
			type("1A02");
			expect(screen.getByRole("alert").textContent).toBe(
				"Another service has this headcode.",
			);
			expect(screen.getByLabelText("Headcode")).toHaveProperty("value", "1A02");
			expect(refs()).toEqual(["1A0", "1A02", "3C01"]);

			type("1A0");
			type("1A04");
			expect(screen.queryByRole("alert")).toBeNull();
			expect(refs()).toEqual(["1A04", "1A02", "3C01"]);
		});

		it("puts the old headcode back when it is left there", () => {
			type("1A0");
			type("1A02");
			fireEvent.blur(screen.getByLabelText("Headcode"));
			expect(refs()).toEqual(["1A01", "1A02", "3C01"]);
			expect(screen.getByLabelText("Headcode")).toHaveProperty("value", "1A01");
			expect(screen.queryByRole("alert")).toBeNull();
		});
	});

	it("offers a train only to a service that creates one", () => {
		seed(timetable(), "1A01");
		render(<TimetableEditor />);
		fireEvent.change(screen.getByLabelText("Max (km/h)"), {
			target: { value: "160" },
		});
		expect(store().timetable.services[0]?.train?.maxSpeedKmh).toBe(160);
		cleanup();

		seed(timetable(), "2B01");
		render(<TimetableEditor />);
		expect(screen.queryByLabelText("Max (km/h)")).toBeNull();
	});

	it("says what a service with no actions is missing", () => {
		seed(timetable(), "3C01");
		render(<TimetableEditor />);
		expect(
			screen.getByText("A service needs a start, and a finish."),
		).toBeDefined();
	});

	it("keeps a half-typed time on its action after a reorder and a delete", () => {
		const tt = timetable();
		const service = defined(tt.services[0], "services[0]");
		service.actions = [
			{
				kind: "stop",
				location: "Ashfield",
				depart: parseSimTime("06:01"),
			},
			{
				kind: "stop",
				location: "Barton",
				depart: parseSimTime("06:01"),
			},
			{ kind: "finishRemainHere" },
		];
		seed(tt, "1A01");
		render(<TimetableEditor />);

		const actionList = screen
			.getAllByRole("list")
			.find((list) => list instanceof HTMLOListElement);
		if (!actionList) throw new Error("no action list");
		const rows = within(actionList).getAllByRole("listitem");
		const first = defined(rows[0], "rows[0]");
		fireEvent.click(defined(within(first).getAllByRole("button")[0], "expand"));
		const depart = screen.getByLabelText("Depart");
		if (!(depart instanceof HTMLInputElement)) {
			throw new Error("expected Depart to be an input");
		}
		fireEvent.change(depart, { target: { value: "9" } });
		expect(depart.value).toBe("9");

		fireEvent.click(
			within(first).getByRole("button", {
				name: "Move Stop at a location down",
			}),
		);
		expect(screen.getByLabelText("Depart")).toBe(depart);
		expect(depart.value).toBe("9");
		expect(store().timetable.services[0]?.actions[1]).toMatchObject({
			kind: "stop",
			location: "Ashfield",
			depart: parseSimTime("06:01"),
		});

		fireEvent.click(screen.getByRole("button", { name: "Remove Remain here" }));
		expect(screen.getByLabelText("Depart")).toBe(depart);
		expect(depart.value).toBe("9");
		expect(store().timetable.services[0]?.actions[1]).toMatchObject({
			kind: "stop",
			location: "Ashfield",
		});
	});

	it("expands, reorders and removes action rows", () => {
		seed(timetable(), "1A01");
		render(<TimetableEditor />);
		const actions = screen.getByRole("list", { name: "" });
		const rows = within(actions).getAllByRole("listitem");
		expect(rows).toHaveLength(4);

		const secondRow = defined(rows[1], "rows[1]");
		fireEvent.click(
			defined(within(secondRow).getAllByRole("button")[0], "row button"),
		);
		expect(store().selectedActionIndex).toBe(1);

		fireEvent.click(
			screen.getByRole("button", { name: "Move Pass a location up" }),
		);
		expect(store().timetable.services[0]?.actions[1]?.kind).toBe("pass");

		fireEvent.click(screen.getByRole("button", { name: "Remove Remain here" }));
		expect(store().timetable.services[0]?.actions).toHaveLength(3);
	});

	it("opens the selected action's form, and arms a cell pick from it", () => {
		seed(timetable(), "1A01");
		useTimetableStore.setState({ selectedActionIndex: 0 });
		render(<TimetableEditor />);
		fireEvent.click(
			screen.getByRole("button", { name: "Pick Rear on the map" }),
		);
		expect(store().pendingCellPick).toEqual({
			serviceRef: "1A01",
			actionIndex: 0,
			field: "rear",
			exitIndex: undefined,
		});
	});

	it("jumps to the action an issue is about", () => {
		seed(timetable(), "2B01");
		render(<TimetableEditor />);
		// The issue, not the action row's summary, which also names 9Z99.
		const issue = screen
			.getAllByRole("button", { name: /9Z99/ })
			.find((b) => !b.textContent?.includes("from"));
		if (!issue) throw new Error("no issue names 9Z99");
		fireEvent.click(issue);
		expect(store().selectedActionIndex).toBe(0);
	});

	it("says so when the selected service has no problems", () => {
		const tt = timetable();
		tt.services = [defined(tt.services[0], "services[0]")];
		seed(tt, "1A01");
		render(<TimetableEditor />);
		expect(screen.getByText("No problems.")).toBeDefined();
	});

	it("seeds a default train when adding a train-creating start action", () => {
		Element.prototype.scrollIntoView = () => {};
		seed(timetable(), "3C01");
		render(<TimetableEditor />);
		expect(
			defined(store().timetable.services[2], "services[2]").train,
		).toBeUndefined();

		fireEvent.click(screen.getByRole("combobox", { name: "Add an action" }));
		fireEvent.click(
			screen.getByRole("option", { name: "Start a new shuttle train" }),
		);

		expect(store().timetable.services[2]?.actions[0]?.kind).toBe(
			"startNewShuttle",
		);
		expect(store().timetable.services[2]?.train).toBeDefined();
	});

	it("adds, edits and removes a service repeat", () => {
		seed(timetable(), "1A01");
		render(<TimetableEditor />);
		fireEvent.click(screen.getByRole("button", { name: /Add repeat/ }));
		expect(store().timetable.services[0]?.repeat).toEqual({
			intervalMinutes: 30,
			headcodeIncrement: 1,
			count: 1,
		});

		fireEvent.change(screen.getByLabelText("Interval (min)"), {
			target: { value: "20" },
		});
		fireEvent.change(screen.getByLabelText("Headcode +"), {
			target: { value: "2" },
		});
		fireEvent.change(screen.getByLabelText("Count"), {
			target: { value: "3" },
		});
		expect(store().timetable.services[0]?.repeat).toEqual({
			intervalMinutes: 20,
			headcodeIncrement: 2,
			count: 3,
		});

		fireEvent.click(screen.getByRole("button", { name: "Remove repeat" }));
		expect(
			defined(store().timetable.services[0], "services[0]").repeat,
		).toBeUndefined();
	});
});

describe("shifting a service's times", () => {
	const button = (name: string) =>
		screen.getByRole<HTMLButtonElement>("button", { name });
	const minutes = (value: string) =>
		fireEvent.change(screen.getByLabelText("Minutes to shift by"), {
			target: { value },
		});
	const start = () => {
		const action = store().timetable.services[1]?.actions[0];
		return action?.kind === "startNewService" ? action.time : null;
	};

	beforeEach(() => {
		seed(timetable(), "2B01");
		render(<TimetableEditor />);
	});

	it("moves the service later and earlier by the minutes given", () => {
		minutes("12");
		fireEvent.click(button("Later"));
		expect(start()).toBe(parseSimTime("07:12"));
		fireEvent.click(button("Earlier"));
		expect(start()).toBe(parseSimTime("07:00"));
	});

	it.each(["", "0", "-5", "1.5"])("takes no shift of %j minutes", (value) => {
		minutes(value);
		expect(button("Earlier").disabled).toBe(true);
		expect(button("Later").disabled).toBe(true);
	});

	it("names the time that stopped a shift until one succeeds", () => {
		minutes("421");
		fireEvent.click(button("Earlier"));
		expect(screen.getByRole("alert").textContent).toContain("07:00");
		expect(start()).toBe(parseSimTime("07:00"));

		minutes("420");
		fireEvent.click(button("Earlier"));
		expect(screen.queryByRole("alert")).toBeNull();
		expect(start()).toBe(0);
	});

	it("drops the refusal when another service is chosen", () => {
		minutes("421");
		fireEvent.click(button("Earlier"));
		act(() => store().selectService("1A01"));
		expect(screen.queryByRole("alert")).toBeNull();
	});
});

describe("reversing a service", () => {
	const reverse = () =>
		screen.getByRole<HTMLButtonElement>("button", { name: "Reverse" });
	const only1A01 = () => {
		const tt = timetable();
		tt.services = [defined(tt.services[0], "services[0]")];
		return tt;
	};

	it("adds the reverse below, selects it, and undoes in one step", () => {
		store().replaceTimetable(only1A01(), null);
		render(<TimetableEditor />);
		expect(reverse().title).toContain("00:00");
		fireEvent.click(reverse());
		expect(store().timetable.services.map((s) => s.ref)).toEqual([
			"1A01",
			"1A02",
		]);
		expect(store().selectedServiceRef).toBe("1A02");
		expect(store().timetable.services[1]?.actions).toMatchObject([
			{ kind: "startNewService", time: 0 },
			{ kind: "pass", time: 0 },
			{ kind: "stop", arrive: parseSimTime("00:09") },
			{ kind: "finishNewService", time: parseSimTime("00:10") },
		]);
		act(() => store().undo(null));
		expect(store().timetable).toEqual(only1A01());
	});

	it.each([
		["2B01", "problems"],
		["3C01", "two or more actions"],
	])("rests on %s and says why", (ref, reason) => {
		seed(timetable(), ref);
		render(<TimetableEditor />);
		expect(reverse().disabled).toBe(true);
		expect(reverse().parentElement?.title).toContain(reason);
	});
});

describe("expanding repeats", () => {
	const expand = () =>
		screen.getByRole<HTMLButtonElement>("button", { name: "Expand repeats" });
	const repeat = { intervalMinutes: 30, headcodeIncrement: 2, count: 2 };
	const time = parseSimTime("07:00");
	const pair = (linkedRepeat = repeat): Timetable => {
		const [first] = timetable().services;
		return {
			...timetable(),
			services: [
				{
					...defined(first, "services[0]"),
					actions: [
						...defined(first, "services[0]").actions.slice(0, -1),
						{ kind: "finishNewService", time, nextRef: "2B01" },
					],
					repeat,
				},
				{
					ref: "2B01",
					actions: [
						{ kind: "startNewService", time, fromRef: "1A01" },
						{ kind: "finishRemainHere" },
					],
					repeat: linkedRepeat,
				},
			],
		};
	};

	it("says how many services it will make, and waits for the answer", () => {
		seed(pair(), "2B01");
		render(<TimetableEditor />);
		fireEvent.click(expand());
		expect(
			screen.getByText("2B01 and 1 linked service will become 6 services."),
		).toBeDefined();
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(screen.queryByText(/will become/)).toBeNull();
		expect(document.activeElement).toBe(expand());
		expect(store().timetable).toEqual(pair());
	});

	it("is one step to undo, and the service stays selected throughout", () => {
		seed(pair(), "2B01");
		render(<TimetableEditor />);
		act(() => store().selectAction(1));
		fireEvent.click(expand());
		fireEvent.click(screen.getByRole("button", { name: "Expand" }));
		const refs = ["1A01", "1A03", "1A05", "2B01", "2B03", "2B05"];
		const selected = { selectedServiceRef: "2B01", selectedActionIndex: 1 };
		expect(store().timetable.services.map((s) => s.ref)).toEqual(refs);
		expect(store()).toMatchObject(selected);
		expect(screen.queryByText(/will become/)).toBeNull();
		expect(expand().title).toBe("This service does not repeat");
		expect(document.activeElement).toBe(expand());

		act(() => store().undo(null));
		expect(store().timetable).toEqual(pair());
		expect(store()).toMatchObject(selected);

		act(() => store().redo(null));
		expect(store().timetable.services.map((s) => s.ref)).toEqual(refs);
		expect(store()).toMatchObject(selected);
	});

	it("drops the question when another service is chosen", () => {
		seed(pair(), "2B01");
		render(<TimetableEditor />);
		fireEvent.click(expand());
		act(() => store().selectService("1A01"));
		expect(screen.queryByText(/will become/)).toBeNull();
	});

	it.each([
		["does not repeat", timetable(), "This service does not repeat"],
		[
			"is in a timetable with problems",
			{ ...pair(), services: pair().services.slice(0, 1) },
			"Fix the timetable's problems",
		],
		[
			"is linked to one that repeats differently",
			pair({ ...repeat, count: 1 }),
			"2B01 is linked to these repeats",
		],
	])("rests when the service %s, and says why", (_, tt, reason) => {
		seed(tt, "1A01");
		render(<TimetableEditor />);
		expect(expand().getAttribute("aria-disabled")).toBe("true");
		fireEvent.click(expand());
		expect(screen.queryByText(/will become/)).toBeNull();
		expect(expand().title).toContain(reason);
	});
});

describe("changing the kind of a start or finish", () => {
	const choose = (from: string, to: string) => {
		fireEvent.click(screen.getByRole("button", { name: new RegExp(from) }));
		fireEvent.click(screen.getByRole("combobox", { name: "Kind" }));
		fireEvent.click(screen.getByRole("option", { name: to }));
	};

	beforeEach(() => {
		Element.prototype.scrollIntoView = () => {};
	});

	it("keeps a start's time and place in the list, and gives a new train its figures", () => {
		store().replaceTimetable(timetable(), null);
		act(() => store().selectService("2B01"));
		render(<TimetableEditor />);
		choose("^Take over from another service", "Start a new train");
		const changed = store().timetable.services[1];
		expect(changed?.actions[0]).toMatchObject({
			kind: "startNew",
			time: parseSimTime("07:00"),
		});
		expect(changed?.train).toBeDefined();
		act(() => store().undo(null));
		expect(store().timetable).toEqual(timetable());
	});

	it("keeps a finish's time, or takes the last action's when it had none", () => {
		seed(timetable(), "1A01");
		render(<TimetableEditor />);
		choose("^Remain here", "Leave the map");
		const finish = () => store().timetable.services[0]?.actions.at(-1);
		expect(finish()).toMatchObject({
			kind: "finishExit",
			time: parseSimTime("06:10"),
		});
		fireEvent.change(screen.getByLabelText("Time"), {
			target: { value: "06:12" },
		});
		fireEvent.click(screen.getByRole("combobox", { name: "Kind" }));
		fireEvent.click(screen.getByRole("option", { name: "Join another train" }));
		expect(finish()).toMatchObject({
			kind: "finishJoin",
			time: parseSimTime("06:12"),
		});
	});

	it("offers only the kinds that can take its place", () => {
		seed(timetable(), "1A01");
		render(<TimetableEditor />);
		fireEvent.click(screen.getByRole("button", { name: /^Start a new train/ }));
		fireEvent.click(screen.getByRole("combobox", { name: "Kind" }));
		expect(screen.queryByRole("option", { name: "Leave the map" })).toBeNull();
		expect(
			screen.getByRole("option", { name: "Start as a split portion" }),
		).toBeDefined();
	});
});

describe("a train type that is not used", () => {
	it("does not block a follow-on service, and can be removed", () => {
		const tt = timetable();
		const first = defined(tt.services[0], "services[0]");
		const bad = { ...defined(first.train, "train"), massTonnes: 0 };
		store().replaceTimetable(
			{ ...tt, services: [{ ...first, train: bad }, ...tt.services.slice(1)] },
			null,
		);
		render(<TimetableEditor />);
		const codes = () =>
			store()
				.issues.filter((i) => i.serviceRef === "1A01")
				.map((i) => i.code);
		expect(codes()).toContain("train-spec");
		act(() =>
			store().updateAction(
				"1A01",
				0,
				{ kind: "startNewService", time: 0, fromRef: "3C01" },
				null,
			),
		);
		expect(codes()).toContain("unused-train");
		expect(codes()).not.toContain("train-spec");
		fireEvent.click(screen.getByRole("button", { name: "Remove train type" }));
		expect(codes()).not.toContain("unused-train");
		expect(
			screen.queryByRole("button", { name: "Remove train type" }),
		).toBeNull();
	});
});

describe("the list of problems", () => {
	it("opens the service of the problem chosen while a comment is selected", () => {
		store().replaceTimetable(
			{ ...timetable(), comments: [{ text: "Up trains", above: 0 }] },
			null,
		);
		act(() => store().selectComment(0));
		render(<TimetableEditor />);
		const issue = defined(
			store().issues.find((i) => i.code === "unknown-service-ref"),
			"issue",
		);
		fireEvent.click(screen.getByRole("button", { name: issue.message }));
		expect(store()).toMatchObject({
			selectedServiceRef: "2B01",
			selectedCommentIndex: null,
			selectedActionIndex: 0,
		});
	});
});

it("lists two services with one headcode without mixing up their rows", () => {
	const errors = vi.spyOn(console, "error").mockImplementation(() => {});
	const [first, second] = timetable().services;
	const twin = { ...defined(second, "services[1]"), ref: "1A01" };
	seed({ ...timetable(), services: [defined(first, "services[0]"), twin] });
	act(() => store().selectService("1A01"));
	render(<TimetableEditor />);
	expect(errors).not.toHaveBeenCalled();
	errors.mockRestore();
	const [, deleteTwin] = screen.getAllByRole("button", { name: "Delete 1A01" });
	fireEvent.click(defined(deleteTwin, "second delete button"));
	expect(store().timetable.services).toEqual([first]);
	expect(store().selectedServiceRef).toBe("1A01");
});
