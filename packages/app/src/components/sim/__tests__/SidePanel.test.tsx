// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SimLayout } from "#/components/sim/SimLayout";
import { TooltipProvider } from "#/components/ui/tooltip";
import { type AppMode, useModeStore } from "#/store/mode-store";
import { useTimetableStore } from "#/store/timetable-store";
import { useWelcomeStore } from "#/store/welcome-store";
import { installBrowserStubs } from "#/test/browser-stubs";

const crash = vi.hoisted(() => ({ operate: false }));

vi.mock("#/components/sim/SimCanvas", () => ({ SimCanvas: () => null }));
vi.mock("#/hooks/useOperateSession", () => ({ useOperateSession: () => {} }));
vi.mock("#/components/sim/operate/OperatePanel", () => ({
	OperatePanel: () => {
		if (crash.operate) throw new Error("boom");
		return <aside aria-label="Operate panel" />;
	},
}));

installBrowserStubs();

function enter(mode: AppMode) {
	act(() => useModeStore.setState({ mode }));
}

function renderIn(mode: AppMode) {
	useModeStore.setState({ mode });
	render(
		<TooltipProvider>
			<SimLayout />
		</TooltipProvider>,
	);
}

const toggle = (name: string) => screen.getByRole("button", { name });

function panelOf(button: HTMLElement): HTMLElement {
	const panel = document.getElementById(
		button.getAttribute("aria-controls") ?? "",
	);
	if (!panel) throw new Error("the button controls nothing");
	return panel;
}

/** why: jsdom has no breakpoints, so the class that hides a narrow panel stands in for what is on screen. */
function expectShown(button: HTMLElement, shown: boolean) {
	expect(button.getAttribute("aria-expanded")).toBe(String(shown));
	expect(panelOf(button).classList.contains("max-lg:invisible")).toBe(!shown);
	expect(document.querySelector("[data-side-panel]")).toBe(
		shown ? panelOf(button) : null,
	);
}

const beginPick = () =>
	act(() =>
		useTimetableStore
			.getState()
			.beginCellPick({ serviceRef: "1A01", actionIndex: 0, field: "rear" }),
	);

beforeEach(() => useWelcomeStore.setState({ open: false }));

afterEach(() => {
	cleanup();
	crash.operate = false;
	vi.restoreAllMocks();
	useWelcomeStore.setState(useWelcomeStore.getInitialState(), true);
	useModeStore.setState(useModeStore.getInitialState(), true);
	useTimetableStore.setState(useTimetableStore.getInitialState(), true);
});

describe("SidePanel", () => {
	it.each([
		["timetable", "timetable", "Timetable editor"],
		["operate", "operate panel", "Operate panel"],
	] as const)(
		"hides and shows the %s panel without unmounting it",
		(mode, name, landmark) => {
			renderIn(mode);
			const button = toggle(`Hide ${name}`);
			const content = within(panelOf(button)).getByLabelText(landmark);
			expectShown(button, true);

			fireEvent.click(button);
			expect(toggle(`Show ${name}`)).toBe(button);
			expectShown(button, false);
			expect(panelOf(button).contains(content)).toBe(true);

			fireEvent.click(button);
			expectShown(toggle(`Hide ${name}`), true);
			expect(panelOf(button).contains(content)).toBe(true);
		},
	);

	it("has no panel or button in railway mode", () => {
		renderIn("railway");
		expect(
			screen.queryByRole("button", {
				name: /^(Hide|Show) (timetable|operate panel)$/,
			}),
		).toBeNull();
	});

	it("shows the new mode's panel after the last one was hidden", () => {
		renderIn("timetable");
		fireEvent.click(toggle("Hide timetable"));
		enter("operate");
		expectShown(toggle("Hide operate panel"), true);
		enter("timetable");
		expectShown(toggle("Hide timetable"), true);
	});

	it("can hide a crashed panel", () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		crash.operate = true;
		renderIn("operate");
		const button = toggle("Hide operate panel");
		within(panelOf(button)).getByText("The operate panel stopped working");
		fireEvent.click(button);
		expectShown(button, false);
	});

	it("steps aside for a cell pick and returns when it is made", () => {
		renderIn("timetable");
		const button = toggle("Hide timetable");
		beginPick();
		expectShown(button, false);
		screen.getByText("Click the map to pick a square");

		act(() =>
			useTimetableStore.getState().completeCellPick({ gx: 1, gy: 2 }, null),
		);
		expectShown(button, true);
		expect(screen.queryByText("Click the map to pick a square")).toBeNull();
	});

	it.each(["Cancel", "Show timetable"])(
		"gives up the pick and returns on %s",
		(name) => {
			renderIn("timetable");
			const button = toggle("Hide timetable");
			beginPick();
			fireEvent.click(toggle(name));
			expect(useTimetableStore.getState().pendingCellPick).toBeNull();
			expectShown(button, true);
		},
	);
});
