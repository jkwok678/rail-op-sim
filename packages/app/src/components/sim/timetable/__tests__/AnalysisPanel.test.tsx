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
import { useClashRanges } from "#/hooks/useTimetableAnalysis";
import { exportTimetableAnalysis } from "#/lib/timetableExport";
import { useEditorStore } from "#/store/editor-store";
import { useTimetableStore } from "#/store/timetable-store";

vi.mock("#/editor/placement", () => ({ placement: { current: { map: {} } } }));
vi.mock("#/lib/timetableExport", () => ({ exportTimetableAnalysis: vi.fn() }));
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

const NOTHING: TimetableAnalysis = {
	arrivals: { withinMinutes: 0, rows: [] },
	departures: { withinMinutes: 0, rows: [] },
	occupancy: [],
	directions: [],
};

const service = (ref: string): Service => ({
	ref,
	actions: [
		{ kind: "startNewService", time: 0, fromRef: "9Z99" },
		{ kind: "changeDirection", time: 0 },
	],
});
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const panel = () =>
	screen.queryByRole("region", { name: "Timetable analysis" });
const analyse = () => fireEvent.click(button("Analyse timetable"));

beforeEach(() => {
	vi.mocked(analyseTimetable).mockImplementation((_, _map, ranges) => ({
		arrivals: { withinMinutes: ranges.arrivals, rows: [] },
		departures: { withinMinutes: ranges.departures, rows: [] },
		occupancy: OCCUPANCY,
		directions: [],
	}));
	useEditorStore.setState({ trackStatus: RAILWAY });
	useClashRanges.setState({ arrivals: 0, departures: 0 });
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

it("lists arrivals close together, starred first, with times and letters", () => {
	const trains = [
		{ ref: "1A01", run: 0, time: 36000, letter: "A" },
		{ ref: "2B01", run: 1, time: 36060, letter: "A" },
	];
	vi.mocked(analyseTimetable).mockReturnValue({
		...NOTHING,
		arrivals: {
			withinMinutes: 1,
			rows: [
				{ location: "Alpha", trains, platforms: 3, full: false },
				{ location: "Beta", trains, platforms: 2, full: true },
			],
		},
	});
	render(<TimetableEditor />);
	analyse();
	const arrivals = screen.getByRole("region", {
		name: "Arrivals close together",
	});
	expect(
		within(arrivals)
			.getAllByRole("listitem")
			.map((row) => row.textContent),
	).toEqual([
		"* Beta2 trains, 2 platforms1A0110:00 A2B01 (repeat 1)10:01 A",
		"Alpha2 trains, 3 platforms1A0110:00 A2B01 (repeat 1)10:01 A",
	]);
	fireEvent.click(within(arrivals).getAllByRole("button")[1] ?? arrivals);
	expect(useTimetableStore.getState().selectedServiceRef).toBe("2B01");
});

it("runs again when the minutes change, and keeps them once closed", () => {
	const minutes = () =>
		screen.getByRole("spinbutton", {
			name: "Arrivals close together: minutes apart",
		});
	const ranges = () => vi.mocked(analyseTimetable).mock.lastCall?.[2];
	render(<TimetableEditor />);
	analyse();
	fireEvent.change(minutes(), { target: { value: "3" } });
	expect(ranges()).toEqual({ arrivals: 3, departures: 0 });
	expect(screen.queryByRole("status")).toBeNull();

	for (const value of ["", "100", "1.5", "-1"]) {
		fireEvent.change(minutes(), { target: { value } });
		expect(minutes().getAttribute("aria-invalid")).toBe("true");
	}
	expect(analyseTimetable).toHaveBeenCalledTimes(2);

	fireEvent.click(button("Close analysis"));
	analyse();
	expect(ranges()).toEqual({ arrivals: 3, departures: 0 });
	expect(minutes()).toHaveProperty("value", "3");
});

it("saves the results, but not once they are out of date", () => {
	render(<TimetableEditor />);
	analyse();
	const { timetable } = useTimetableStore.getState();
	fireEvent.click(button("Save analysis"));
	expect(exportTimetableAnalysis).toHaveBeenCalledExactlyOnceWith(
		{ ...NOTHING, occupancy: OCCUPANCY },
		timetable,
	);

	act(() => useTimetableStore.getState().setTitle("Sunday", new Map_()));
	const save = button("Save analysis");
	expect(save.getAttribute("aria-disabled")).toBe("true");
	expect(save.title).toContain("run it again first");
	fireEvent.click(save);
	expect(exportTimetableAnalysis).toHaveBeenCalledTimes(1);
});

it("words each direction finding as a hint, and opens its action", () => {
	const finding = { ref: "2B01", actionIndex: 1, location: "Alpha" };
	vi.mocked(analyseTimetable).mockReturnValue({
		...NOTHING,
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
	vi.mocked(analyseTimetable).mockReturnValue(NOTHING);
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

it("stays out of date when the minutes changed while it could not run, even once the timetable is back as it was", () => {
	useTimetableStore.getState().replaceTimetable(
		{
			...createEmptyTimetable(),
			services: [service("1A01"), service("2B01")],
		},
		new Map_(),
	);
	render(<TimetableEditor />);
	analyse();
	act(() => {
		useTimetableStore.getState().setTitle("Sunday", new Map_());
		useEditorStore.setState({ trackStatus: null });
	});
	fireEvent.change(
		screen.getByRole("spinbutton", {
			name: "Arrivals close together: minutes apart",
		}),
		{ target: { value: "5" } },
	);
	act(() => {
		useTimetableStore.getState().undo(new Map_());
		useEditorStore.setState({ trackStatus: RAILWAY });
	});
	expect(analyseTimetable).toHaveBeenCalledTimes(1);
	expect(screen.getByRole("status").textContent).toContain("Out of date");
	fireEvent.click(button("Save analysis"));
	expect(exportTimetableAnalysis).not.toHaveBeenCalled();
	fireEvent.click(button("Run again"));
	expect(screen.queryByRole("status")).toBeNull();
});

it("closes when another timetable is loaded, but not when this one is edited", () => {
	render(<TimetableEditor />);
	analyse();
	act(() => useTimetableStore.getState().removeService("2B01", new Map_()));
	expect(panel()).not.toBeNull();
	fireEvent.click(button("2B01 (repeat 2)"));
	expect(useTimetableStore.getState().selectedServiceRef).toBeNull();
	act(() =>
		useTimetableStore
			.getState()
			.replaceTimetable(createEmptyTimetable(), new Map_()),
	);
	expect(panel()).toBeNull();
});
