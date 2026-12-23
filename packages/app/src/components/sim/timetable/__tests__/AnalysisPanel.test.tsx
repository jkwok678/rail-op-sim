// @vitest-environment jsdom

import {
	analyseTimetable,
	createEmptyTimetable,
	Map as Map_,
	type Service,
	type TimetableAnalysis,
} from "@rail-op-sim/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TimetableEditor } from "#/components/sim/timetable/TimetableEditor";
import { useEditorStore } from "#/store/editor-store";
import { useTimetableStore } from "#/store/timetable-store";

vi.mock("#/editor/placement", () => ({ placement: { current: { map: {} } } }));
vi.mock("@rail-op-sim/shared", async (original) => ({
	...(await original<typeof import("@rail-op-sim/shared")>()),
	getLocationNames: () => [],
	validateTimetable: () => [],
	analyseTimetable: vi.fn(),
}));

const RAILWAY = {
	connected: true,
	complete: true,
	total: 3,
	dangling: 0,
	unnamed: 0,
	unpairedLinked: 0,
	undirected: 0,
	brokenRoutes: 0,
	firstIssue: null,
};

const OCCUPANCY: TimetableAnalysis["occupancy"] = [
	{
		location: "Alpha",
		from: 36000,
		to: 36000,
		platforms: 2,
		overfull: false,
		trains: [
			{ ref: "1A01", run: 0, remainsHere: false },
			{ ref: "2B01", run: 2, remainsHere: false },
		],
	},
	{
		location: "Beta",
		from: 39600,
		to: 39900,
		platforms: 1,
		overfull: true,
		trains: [
			{ ref: "1A01", run: 0, remainsHere: false },
			{ ref: "2B01", run: 0, remainsHere: true },
		],
	},
];

const service = (ref: string): Service => ({ ref, actions: [] });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const panel = () =>
	screen.queryByRole("region", { name: "Timetable analysis" });
const analyse = () => fireEvent.click(button("Analyse timetable"));

beforeEach(() => {
	vi.mocked(analyseTimetable).mockReturnValue({
		occupancy: OCCUPANCY,
		directions: [],
	});
	useEditorStore.setState({ trackStatus: RAILWAY });
	useTimetableStore.setState({
		timetable: {
			...createEmptyTimetable(),
			services: [service("1A01"), service("2B01")],
		},
		issues: [],
		selectedServiceRef: null,
	});
});

afterEach(() => {
	cleanup();
	vi.clearAllMocks();
	useEditorStore.setState({ trackStatus: null });
});

it("lists starred rows first, with the times, trains and platforms", () => {
	render(<TimetableEditor />);
	expect(panel()).toBeNull();
	analyse();
	expect(
		within(panel() ?? document.body)
			.getAllByRole("listitem")
			.map((row) => row.textContent),
	).toEqual([
		"* Beta11:00 to 11:052 trains, 1 platform1A012B01 remains here",
		"Alpha10:002 trains, 2 platforms1A012B01 (repeat 2)",
	]);
});

it("opens a train's service, and closes", () => {
	render(<TimetableEditor />);
	analyse();
	fireEvent.click(button("2B01 (repeat 2)"));
	expect(useTimetableStore.getState().selectedServiceRef).toBe("2B01");
	fireEvent.click(button("Close analysis"));
	expect(panel()).toBeNull();
});

it("words each direction finding as a hint, and opens its action", () => {
	const finding = { ref: "2B01", actionIndex: 1, location: "Alpha" };
	vi.mocked(analyseTimetable).mockReturnValue({
		occupancy: [],
		directions: [
			{ ...finding, check: "changeMayBeMissing" },
			{ ...finding, check: "changeMayBeUnneeded", actionIndex: 2 },
			{
				check: "startsFacingBuffers",
				ref: "1A01",
				actionIndex: 0,
				location: null,
			},
		],
	});
	render(<TimetableEditor />);
	analyse();
	const section = within(screen.getByRole("region", { name: "Directions" }));
	expect(
		section.getAllByRole("listitem").map((row) => row.textContent),
	).toEqual([
		"2B01 at Alphachange of direction may be missing",
		"2B01 at Alphachange of direction may not be needed",
		"1A01may start facing buffers",
	]);
	const [first] = section.getAllByRole("button");
	if (!first) throw new Error("no finding to open");
	fireEvent.click(first);
	expect(useTimetableStore.getState()).toMatchObject({
		selectedServiceRef: "2B01",
		selectedActionIndex: 1,
	});
});

it("says when there is nothing to report", () => {
	vi.mocked(analyseTimetable).mockReturnValue({
		occupancy: [],
		directions: [],
	});
	render(<TimetableEditor />);
	analyse();
	expect(panel()?.textContent).toContain("Nothing to report");
});

it("is out of date once the timetable or the railway changes, until it is run again", () => {
	render(<TimetableEditor />);
	analyse();
	expect(screen.queryByRole("status")).toBeNull();

	act(() => useTimetableStore.getState().setTitle("Sunday", new Map_()));
	expect(screen.getByRole("status").textContent).toContain("Out of date");
	fireEvent.click(button("Run again"));
	expect(screen.queryByRole("status")).toBeNull();
	expect(analyseTimetable).toHaveBeenCalledTimes(2);

	act(() => useEditorStore.setState({ trackStatus: { ...RAILWAY } }));
	expect(screen.getByRole("status").textContent).toContain("Out of date");
});

it.each([
	[
		"Build a railway first",
		() => useEditorStore.setState({ trackStatus: null }),
	],
	[
		"Write a timetable first",
		() => useTimetableStore.setState({ timetable: createEmptyTimetable() }),
	],
])("does not run, and says why: %s", (reason, given) => {
	given();
	render(<TimetableEditor />);
	const control = button("Analyse timetable");
	expect(control.getAttribute("aria-disabled")).toBe("true");
	expect(control.title).toContain(reason);
	fireEvent.click(control);
	expect(analyseTimetable).not.toHaveBeenCalled();
	expect(panel()).toBeNull();
});
