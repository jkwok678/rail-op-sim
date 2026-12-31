// @vitest-environment jsdom
import { emptyCounters, emptyScoring, type SimView } from "@rail-op-sim/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OperatePanel } from "#/components/sim/operate/OperatePanel";
import {
	defined,
	expectInstance,
	simView,
	trainView,
} from "#/lib/__tests__/test-helpers";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";

const sent = vi.hoisted((): unknown[] => []);
vi.mock("#/lib/operateActions", async (importOriginal) => ({
	...(await importOriginal<typeof import("#/lib/operateActions")>()),
	savePerformanceLog: () => {
		sent.push("save log");
	},
}));
vi.mock("#/store/sim-bridge", () => ({
	simCommand: async (cmd: unknown) => {
		sent.push(cmd);
		return { ok: true };
	},
	restartSimSession: () => {
		sent.push("restart");
	},
}));

const view = (over: Partial<SimView> = {}): SimView => ({
	time: 6 * 3600 + 5,
	run: "prestart",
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
	disruptions: { delays: "none", trainFailureHours: 0, failures: "none" },
	failures: [],
	...over,
});

beforeEach(() => {
	sent.length = 0;
	useOperateStore.getState().reset();
});
afterEach(cleanup);

describe("OperatePanel", () => {
	it("shows a spinner in the train list while the engine starts", () => {
		render(<OperatePanel />);
		expect(screen.getByRole("status", { name: "Starting the simulation" }));
		expect(screen.getByText("Starting the simulation…")).toBeTruthy();
		useOperateStore.setState({ status: "loading" });
		expect(screen.getByText("Starting the simulation…")).toBeTruthy();
	});

	it("has each section once", () => {
		useOperateStore.setState({ status: "ready", view: view() });
		render(<OperatePanel />);
		for (const name of [
			"Next in",
			"Actions due",
			"Disruptions",
			"Performance summary",
			"Performance log",
		]) {
			expect(screen.getAllByText(name), name).toHaveLength(1);
		}
	});

	it("says the clock has not started when nothing is on the railway before Run", () => {
		useOperateStore.setState({ status: "ready", view: view() });
		render(<OperatePanel />);
		expect(screen.getByText(/The clock has not started/)).toBeTruthy();
		expect(screen.queryByText("No trains on the railway yet.")).toBeNull();
	});

	it("keeps the plain empty message once the clock has run", () => {
		useOperateStore.setState({
			status: "ready",
			view: view({ run: "running" }),
		});
		render(<OperatePanel />);
		expect(screen.getByText("No trains on the railway yet.")).toBeTruthy();
	});

	it("replaces the train list with an error state, controls disabled, log kept", () => {
		useOperateStore.setState({
			status: "error",
			error: "worker exploded",
			view: view(),
			log: [{ seq: 1, time: 0, level: "error", text: "06:00:00 ERROR: oops" }],
		});
		render(<OperatePanel />);
		const alert = screen.getByRole("alert");
		expect(alert.textContent).toContain("The simulation stopped");
		expect(alert.textContent).toContain("worker exploded");
		expect(
			expectInstance(
				screen.getByRole("button", { name: /Run/ }),
				HTMLButtonElement,
			).disabled,
		).toBe(true);
		expect(
			expectInstance(
				screen.getByRole("radio", { name: /Unrestricted/ }),
				HTMLButtonElement,
			).disabled,
		).toBe(true);
		expect(screen.getByRole("log").textContent).toContain("ERROR: oops");
	});

	it("offers to save the log once the session is up, and not after it fails", () => {
		useOperateStore.setState({ status: "ready", view: view() });
		render(<OperatePanel />);
		fireEvent.click(screen.getByRole("button", { name: "Save log" }));
		expect(sent).toEqual(["save log"]);
		cleanup();
		useOperateStore.setState({ status: "error", error: "boom" });
		render(<OperatePanel />);
		expect(
			expectInstance(
				screen.getByRole("button", { name: "Save log" }),
				HTMLButtonElement,
			).disabled,
		).toBe(true);
	});

	it("restarts the session from the error state", () => {
		useOperateStore.setState({ status: "error", error: "boom" });
		render(<OperatePanel />);
		fireEvent.click(screen.getByRole("button", { name: "Restart session" }));
		expect(sent).toEqual(["restart"]);
	});

	it("goes back to the railway from the error state without asking", () => {
		useModeStore.setState({ mode: "operate" });
		useOperateStore.setState({
			status: "error",
			error: "boom",
			view: view({ run: "running" }),
		});
		render(<OperatePanel />);
		fireEvent.click(screen.getByRole("button", { name: "Back to railway" }));
		expect(useModeStore.getState().mode).toBe("railway");
	});

	it("shows the clock and starts it", () => {
		useOperateStore.setState({ view: view() });
		render(<OperatePanel />);
		expect(screen.getByLabelText("Timetable clock").textContent).toBe(
			"06:00:05",
		);
		expect(screen.getByText("Ready to start")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: /Run/ }));
		expect(sent).toEqual([{ type: "run" }]);
	});

	it("pauses a running clock and changes its speed", () => {
		useOperateStore.setState({ view: view({ run: "running", speed: 2 }) });
		render(<OperatePanel />);
		fireEvent.click(screen.getByRole("button", { name: /Pause/ }));
		fireEvent.click(screen.getByRole("button", { name: "Faster" }));
		expect(sent).toEqual([{ type: "pause" }, { type: "setSpeed", speed: 4 }]);
	});

	it("moves the clock on only before the start or while paused", () => {
		useOperateStore.setState({ view: view({ run: "paused" }) });
		const { rerender } = render(<OperatePanel />);
		const button = (name: string) =>
			expectInstance(screen.getByRole("button", { name }), HTMLButtonElement);
		fireEvent.click(button("Move the clock on 10 minutes"));
		fireEvent.click(button("Reset"));
		expect(screen.queryByRole("button", { name: "Set clock" })).toBeNull();
		fireEvent.click(button("Move the clock on 10 minutes"));
		fireEvent.click(button("Move the clock on 1 hour"));
		fireEvent.click(button("Move the clock on 1 minute"));
		expect(sent).toEqual([]);
		fireEvent.click(button("Set clock"));
		expect(sent).toEqual([{ type: "jumpClock", minutes: 71 }]);
		expect(screen.queryByRole("button", { name: "Set clock" })).toBeNull();
		act(() => useOperateStore.setState({ view: view({ run: "running" }) }));
		rerender(<OperatePanel />);
		expect(
			screen.queryByRole("button", { name: "Move the clock on 1 minute" }),
		).toBeNull();
		act(() => useOperateStore.setState({ view: view({ run: "prestart" }) }));
		expect(button("Move the clock on 1 minute")).toBeTruthy();
	});

	it("chooses the route kind and arms cancelling", () => {
		useOperateStore.setState({ view: view() });
		render(<OperatePanel />);
		fireEvent.click(screen.getByRole("radio", { name: /Unrestricted/ }));
		expect(useOperateStore.getState().routeKind).toBe("unrestricted");
		const callOnBtn = expectInstance(
			screen.getByRole("button", { name: /Calling-on/ }),
			HTMLButtonElement,
		);
		expect(callOnBtn.disabled).toBe(true);
		fireEvent.click(screen.getByRole("button", { name: /Cancel/ }));
		expect(useOperateStore.getState().cancelArmed).toBe(true);
		expect(
			screen.getByText(
				"Click a route's start to cancel it, or a signal on it to cut it there.",
			),
		).toBeTruthy();
	});

	it("sets every automatic route at once", async () => {
		useOperateStore.setState({ view: view(), routeStart: { gx: 1, gy: 0 } });
		render(<OperatePanel />);
		fireEvent.click(screen.getByRole("button", { name: /Set all automatic/ }));
		expect(sent).toEqual([{ type: "setAllAutoRoutes" }]);
		await vi.waitFor(() =>
			expect(useOperateStore.getState().routeStart).toBeNull(),
		);
	});

	it("will not set every automatic route while paused", () => {
		useOperateStore.setState({ view: view({ run: "paused" }) });
		render(<OperatePanel />);
		const button = expectInstance(
			screen.getByRole("button", { name: /Set all automatic/ }),
			HTMLButtonElement,
		);
		expect(button.disabled).toBe(true);
	});

	it("lists trains and what they do next, and opens train menu on right-click", () => {
		useOperateStore.setState({
			status: "ready",
			view: view({
				trains: [
					{
						id: 1,
						headcode: "1A01",
						description: "",
						status: "waiting",
						wait: "signal",
						speedKmh: 0,
						segs: [],
						next: "arr Barton 06:10",
						timetableIndex: 0,
						arrived: false,
						workingDone: false,
						signallerControl: true,
						signallerMode: "stop",
						canRestoreTimetable: true,
						followOnServiceRef: null,
						reminder: "Hold at home",
						callingOnAllowed: false,
						failed: false,
					},
				],
			}),
		});
		render(<OperatePanel />);
		expect(screen.getByText("1A01")).toBeTruthy();
		expect(screen.getByText("SC")).toBeTruthy();
		expect(screen.getByText("Note")).toBeTruthy();
		expect(screen.getByText("At signal")).toBeTruthy();
		expect(screen.getByText("arr Barton 06:10")).toBeTruthy();
		expect(
			expectInstance(
				screen.getByRole("button", { name: /Calling-on/ }),
				HTMLButtonElement,
			).disabled,
		).toBe(true);
		fireEvent.contextMenu(screen.getByText("1A01"), {
			clientX: 120,
			clientY: 240,
		});
		expect(useOperateStore.getState().trainMenu).toEqual({
			trainId: 1,
			screenX: 120,
			screenY: 240,
		});
	});

	it("opens one train's timetable at a time, and closes it again", () => {
		useOperateStore.setState({
			status: "ready",
			view: simView({
				trains: [
					trainView({ id: 1, headcode: "1A01", timetableIndex: 1 }),
					trainView({ id: 2, headcode: "2B02", timetableIndex: 1 }),
				],
			}),
			timetables: {
				1: [
					{ time: "06:00", label: "start" },
					{ time: "06:05", label: "arr Ashfield" },
				],
				2: [{ time: "06:10", label: "arr Barton" }],
			},
		});
		render(<OperatePanel />);
		const headcode = (name: string) => screen.getByRole("button", { name });
		const expanded = (name: string) =>
			headcode(name).getAttribute("aria-expanded");

		fireEvent.click(headcode("1A01"));
		expect(expanded("1A01")).toBe("true");
		expect(
			defined(screen.getByText("start").closest("li")).className,
		).toContain("line-through");
		expect(
			defined(screen.getByText("arr Ashfield").closest("li")).className,
		).toContain("font-semibold");

		fireEvent.click(headcode("2B02"));
		expect(expanded("1A01")).toBe("false");
		expect(screen.queryByText("arr Ashfield")).toBeNull();
		expect(screen.getByText("arr Barton")).toBeTruthy();

		// why: anywhere on the row does what the headcode does.
		fireEvent.click(defined(headcode("2B02").closest("tr")));
		expect(expanded("2B02")).toBe("false");
		expect(screen.queryByText("arr Barton")).toBeNull();
	});

	it("opens a long timetable at the train's next step", () => {
		const offset = vi
			.spyOn(HTMLElement.prototype, "offsetTop", "get")
			.mockImplementation(function (this: HTMLElement) {
				return this.getAttribute("aria-current") === "step" ? 340 : 40;
			});
		useOperateStore.setState({
			status: "ready",
			view: simView({
				trains: [trainView({ id: 1, headcode: "1A01", timetableIndex: 1 })],
			}),
			timetables: {
				1: [
					{ time: "06:00", label: "start" },
					{ time: "06:05", label: "arr Ashfield" },
				],
			},
		});
		render(<OperatePanel />);
		fireEvent.click(screen.getByRole("button", { name: "1A01" }));
		const next = defined(screen.getByText("arr Ashfield").closest("li"));
		expect(defined(next.closest("ul")).scrollTop).toBe(300);
		offset.mockRestore();
	});

	it("drops the timetable of a train that leaves while it is open", () => {
		useOperateStore.setState({
			status: "ready",
			view: simView({ trains: [trainView({ id: 1, headcode: "1A01" })] }),
			timetables: { 1: [{ time: "06:00", label: "start" }] },
		});
		render(<OperatePanel />);
		fireEvent.click(screen.getByRole("button", { name: "1A01" }));
		expect(screen.getByText("start")).toBeTruthy();
		act(() => useOperateStore.getState().setView(simView()));
		expect(screen.queryByText("start")).toBeNull();
		expect(screen.queryByRole("button", { name: "1A01" })).toBeNull();
	});

	it("opens the train menu from the row's button without opening the timetable", () => {
		useOperateStore.setState({
			status: "ready",
			view: simView({ trains: [trainView({ id: 1, headcode: "1A01" })] }),
		});
		render(<OperatePanel />);
		const button = screen.getByRole("button", { name: "Controls for 1A01" });
		vi.spyOn(button, "getBoundingClientRect").mockReturnValue(
			new DOMRect(30, 40, 20, 10),
		);
		fireEvent.click(button);
		expect(useOperateStore.getState().trainMenu).toEqual({
			trainId: 1,
			screenX: 30,
			screenY: 50,
		});
		expect(
			screen
				.getByRole("button", { name: "1A01" })
				.getAttribute("aria-expanded"),
		).toBe("false");
	});

	it("shows the log and the last refusal", () => {
		useOperateStore.setState({
			view: view(),
			log: [{ seq: 1, time: 0, level: "error", text: "06:00:00 ERROR: oops" }],
			notice: "There is a train in the way.",
		});
		render(<OperatePanel />);
		expect(screen.getByRole("log").textContent).toContain("ERROR: oops");
		expect(screen.getByText("There is a train in the way.")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Hide" }));
		expect(screen.queryByRole("log")).toBeNull();
	});

	it("shows the performance summary headline collapsed by default", () => {
		useOperateStore.setState({ status: "ready", view: view() });
		render(<OperatePanel />);
		expect(screen.getByText("Performance summary")).toBeTruthy();
		expect(
			screen.getByText(
				(_, el) => el?.textContent === "No score · — on time · 0 incidents",
			),
		).toBeTruthy();
		expect(
			screen.queryByRole("region", { name: "Performance summary" }),
		).toBeNull();
		const toggle = screen.getByRole("button", { name: "Show" });
		expect(toggle.getAttribute("aria-expanded")).toBe("false");
	});

	it("shows the train failures, and the hours between them only when they are set", () => {
		const show = (trainFailureHours: number) => {
			useOperateStore.setState({
				status: "ready",
				showSummary: true,
				view: view({
					counters: { ...emptyCounters(), trainFailures: 3 },
					disruptions: { ...view().disruptions, trainFailureHours },
				}),
			});
			render(<OperatePanel />);
			const region = screen.getByRole("region", {
				name: "Performance summary",
			});
			const values = [
				"Train failures",
				"Mean hours between train failures",
			].map(
				(label) =>
					within(region).queryByText(label)?.nextElementSibling?.textContent,
			);
			cleanup();
			return values;
		};
		expect(show(24)).toEqual(["3", "24"]);
		expect(show(0)).toEqual(["3", undefined]);
	});

	it("expands the performance summary with event rows and incidents", () => {
		useOperateStore.setState({
			status: "ready",
			view: view({
				counters: {
					...emptyCounters(),
					onTimeArrivals: 9,
					lateArrivals: 1,
					totLateArrMins: 4,
					spads: 1,
					excessLcDownMins: 2.5,
				},
			}),
		});
		render(<OperatePanel />);
		expect(
			screen.getByText(
				(_, el) =>
					el?.textContent ===
					"Score 5% · 90% on time · 1 incident · 2.5 min excess crossing time",
			),
		).toBeTruthy();
		expect(screen.getByText("1 incident").className).toContain(
			"text-destructive",
		);
		expect(
			screen.getByText("2.5 min excess crossing time").className,
		).toContain("text-amber-700");

		const toggle = screen.getByRole("button", { name: "Show" });
		fireEvent.click(toggle);
		expect(toggle.getAttribute("aria-expanded")).toBe("true");

		const region = screen.getByRole("region", { name: "Performance summary" });
		expect(
			within(region)
				.getByRole("columnheader", { name: "Late min Σ" })
				.querySelector("abbr")?.title,
		).toBe("Total minutes late");
		const arrivalsRow = within(region)
			.getByRole("rowheader", { name: "Arrivals" })
			.closest("tr");
		expect(arrivalsRow).not.toBeNull();
		expect(
			within(expectInstance(arrivalsRow, HTMLTableRowElement))
				.getAllByRole("cell")
				.map((c) => c.textContent),
		).toEqual(["9", "1", "0", "4", "0"]);

		const departuresRow = within(region)
			.getByRole("rowheader", { name: "Departures" })
			.closest("tr");
		expect(departuresRow).not.toBeNull();
		expect(
			within(expectInstance(departuresRow, HTMLTableRowElement))
				.getAllByRole("cell")
				.map((c) => c.textContent),
		).toEqual(["0", "0", "—", "0", "—"]);

		const spadLabel = within(region).getByText("SPADs");
		const spadValue = spadLabel.nextElementSibling;
		expect(spadValue?.textContent).toBe("1");
		expect(spadValue?.className).toContain("text-destructive");

		expect(within(region).getByText("5%")).toBeTruthy();
		expect(
			within(region).getByText("· Disastrous - potential loss of life"),
		).toBeTruthy();

		const lcLabel = within(region).getByText("Excess crossing-down time");
		const lcValue = lcLabel.nextElementSibling;
		expect(lcValue?.textContent).toBe("2.5 min");
		expect(lcValue?.className).toContain("text-amber-700");
	});

	it("shows skipped events, unreached locations and the maximum lateness in the summary", () => {
		const line = "06:07:40: 2F47 arrived at Old Street 12 minutes late";
		useOperateStore.setState({
			status: "ready",
			view: view({
				time: 6 * 3600 + 30 * 60,
				counters: {
					...emptyCounters(),
					onTimeArrivals: 1,
					skippedEvents: 2,
				},
				scoring: {
					...emptyScoring(),
					// booked 06:20 and 06:25, so 10 and 5 minutes late at 06:30
					unreached: { count: 2, bookedSum: 6 * 3600 * 2 + 45 * 60 },
					maxLateness: { mins: 12, line },
				},
			}),
		});
		render(<OperatePanel />);
		fireEvent.click(screen.getByRole("button", { name: "Show" }));
		const region = screen.getByRole("region", { name: "Performance summary" });
		const rowValue = (label: string) =>
			within(region).getByText(label).nextElementSibling?.textContent;
		expect(rowValue("Skipped timetable events")).toBe("2");
		expect(rowValue("Locations trains failed to reach")).toBe(
			"2 (average 7.5 min late)",
		);
		expect(rowValue("Maximum lateness")).toBe("12 minutes");
		expect(within(region).getByText(line)).toBeTruthy();
		// 3 events, 7.5 + 7.5 + 30 = 45 minutes late: 100 * exp(-0.1732 * 45 / 3) = 7
		expect(within(region).getByText("7%")).toBeTruthy();
		expect(within(region).getByText("· Dire")).toBeTruthy();
	});

	it("scrolls only the performance log's own box when a line is added", () => {
		const scroll = vi.fn();
		Element.prototype.scrollIntoView = scroll;
		const height = vi
			.spyOn(Element.prototype, "scrollHeight", "get")
			.mockReturnValue(500);
		useOperateStore.setState({
			status: "ready",
			view: view(),
			log: [{ seq: 1, time: 0, level: "info", text: "06:00 started" }],
		});
		render(<OperatePanel />);
		const log = screen.getByRole("log");
		expect(log.scrollTop).toBe(500);

		height.mockReturnValue(520);
		act(() => {
			useOperateStore
				.getState()
				.appendLog([{ time: 1, level: "info", text: "06:00 next" }]);
		});
		expect(log.scrollTop).toBe(520);
		expect(scroll).not.toHaveBeenCalled();
		height.mockRestore();
	});

	describe("performance log scrolling", () => {
		const LOG_LIMIT = 2000;
		const BOX_HEIGHT = 192;
		let contentHeight = 0;

		beforeEach(() => {
			contentHeight = 1000;
			vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(
				() => contentHeight,
			);
			vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(
				BOX_HEIGHT,
			);
		});
		afterEach(() => {
			vi.restoreAllMocks();
		});

		const addLines = (count: number) =>
			act(() => {
				useOperateStore.getState().appendLog(
					Array.from({ length: count }, (_, i) => ({
						time: i,
						level: "info" as const,
						text: `line ${i}`,
					})),
				);
			});
		const openLog = (lines: number) => {
			useOperateStore.setState({ status: "ready", view: view() });
			addLines(lines);
			render(<OperatePanel />);
			return screen.getByRole("log");
		};
		const scrollTo = (log: HTMLElement, top: number) => {
			log.scrollTop = top;
			fireEvent.scroll(log);
		};

		it("stays where the reader scrolled to when a line is added", () => {
			const log = openLog(50);
			scrollTo(log, 100);
			addLines(1);
			expect(log.scrollTop).toBe(100);
		});

		it("follows again once the reader is back at the end", () => {
			const log = openLog(50);
			scrollTo(log, 100);
			scrollTo(log, contentHeight - BOX_HEIGHT);
			contentHeight = 1015;
			addLines(1);
			expect(log.scrollTop).toBe(1015);
		});

		it("does not jump the last few pixels when the reader nears the end", () => {
			const log = openLog(50);
			const nearEnd = contentHeight - BOX_HEIGHT - 10;
			scrollTo(log, 100);
			scrollTo(log, nearEnd);
			expect(log.scrollTop).toBe(nearEnd);
			addLines(1);
			expect(log.scrollTop).toBe(contentHeight);
		});

		it("still follows when the oldest lines are dropped to make room", () => {
			const log = openLog(LOG_LIMIT);
			scrollTo(log, contentHeight - BOX_HEIGHT);
			addLines(1);
			expect(useOperateStore.getState().log).toHaveLength(LOG_LIMIT);
			expect(log.scrollTop).toBe(contentHeight);
		});

		it("follows a restarted session, even if the last one was scrolled up", () => {
			const log = openLog(50);
			scrollTo(log, 100);
			act(() => useOperateStore.getState().reset());
			addLines(1);
			expect(log.scrollTop).toBe(contentHeight);
		});
	});

	it("renders nothing for the performance summary while loading with no view", () => {
		useOperateStore.setState({ status: "loading", view: null });
		render(<OperatePanel />);
		expect(screen.queryByText("Performance summary")).toBeNull();
		expect(
			screen.queryByRole("region", { name: "Performance summary" }),
		).toBeNull();
	});
});
