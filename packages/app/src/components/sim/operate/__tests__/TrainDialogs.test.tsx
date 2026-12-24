// @vitest-environment jsdom
import type { TrainView } from "@rail-op-sim/shared";
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TrainDialogs } from "#/components/sim/operate/TrainDialogs";
import { simView } from "#/lib/__tests__/test-helpers";
import { useOperateStore } from "#/store/operate-store";

const sent = vi.hoisted((): unknown[] => []);
vi.mock("#/store/sim-bridge", () => ({
	simCommand: async (cmd: unknown) => {
		sent.push(cmd);
		return { ok: true };
	},
}));

const train = (over: Partial<TrainView> = {}): TrainView => ({
	id: 1,
	headcode: "1A01",
	description: "",
	status: "dwelling",
	wait: null,
	speedKmh: 0,
	segs: [],
	next: "",
	timetableIndex: 1,
	arrived: false,
	workingDone: false,
	signallerControl: false,
	signallerMode: "stop",
	canRestoreTimetable: false,
	followOnServiceRef: "2B99",
	reminder: null,
	callingOnAllowed: false,
	failed: false,
	...over,
});

beforeEach(() => {
	sent.length = 0;
	useOperateStore.getState().reset();
	useOperateStore.setState({
		view: simView({ trains: [train()] }),
		timetables: {
			1: [
				{ time: "06:00", label: "start" },
				{ time: "06:02", label: "Ashfield" },
				{ time: "06:05", label: "Barton" },
				{ time: "06:10", label: "exit" },
			],
		},
	});
});
afterEach(cleanup);

describe("TrainDialogs", () => {
	it("submits skipActions to selected future step and excludes the finish row", () => {
		useOperateStore.getState().openTrainDialog("skipActions", 1);
		render(<TrainDialogs />);
		expect(screen.queryByRole("option", { name: /exit/ })).toBeNull();
		fireEvent.click(screen.getByRole("option", { name: /Barton/ }));
		fireEvent.click(screen.getByRole("button", { name: "Skip to selected" }));
		expect(sent).toEqual([{ type: "skipActions", trainId: 1, toIndex: 2 }]);
		expect(useOperateStore.getState().trainDialog).toBeNull();
	});

	it("confirms becomeNewService for the booked follow-on service", () => {
		useOperateStore.getState().openTrainDialog("becomeNewService", 1);
		render(<TrainDialogs />);
		expect(screen.getByText(/become follow-on service 2B99/i)).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Become 2B99" }));
		expect(sent).toEqual([{ type: "becomeNewService", trainId: 1 }]);
		expect(useOperateStore.getState().trainDialog).toBeNull();
	});

	it("confirms removeTrain before dispatching command", () => {
		useOperateStore.getState().openTrainDialog("removeTrain", 1);
		render(<TrainDialogs />);
		fireEvent.click(screen.getByRole("button", { name: "Remove train" }));
		expect(sent).toEqual([{ type: "removeTrain", trainId: 1 }]);
		expect(useOperateStore.getState().trainDialog).toBeNull();
	});

	it("sets a reminder on a chosen action, from the one to come onwards", () => {
		useOperateStore.getState().openTrainDialog("setActionReminder", 1);
		render(<TrainDialogs />);
		const options = screen.getAllByRole("option");
		expect(options.map((o) => o.textContent)).toEqual([
			"06:02Ashfield",
			"06:05Barton",
			"06:10exit",
		]);
		fireEvent.click(screen.getByRole("option", { name: /Barton/ }));
		fireEvent.click(screen.getByRole("button", { name: "Set reminder" }));
		expect(sent).toEqual([
			{ type: "setActionReminder", trainId: 1, index: 2, departure: false },
		]);
		expect(useOperateStore.getState().trainDialog).toBeNull();
	});

	const splitStop = {
		time: "06:05–06:07",
		label: "Barton",
		split: {
			arrival: { time: "06:05", label: "arr Barton" },
			departure: { time: "06:07", label: "dep Barton" },
		},
	};

	it("lists a stop's arrival and departure apart", () => {
		useOperateStore.setState({
			timetables: { 1: [{ time: "06:00", label: "start" }, splitStop] },
		});
		useOperateStore.getState().openTrainDialog("setActionReminder", 1);
		render(<TrainDialogs />);
		expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
			"06:05arr Barton",
			"06:07dep Barton",
		]);
		fireEvent.click(screen.getByRole("option", { name: /dep Barton/ }));
		fireEvent.click(screen.getByRole("button", { name: "Set reminder" }));
		expect(sent).toEqual([
			{ type: "setActionReminder", trainId: 1, index: 1, departure: true },
		]);
	});

	it("lists only the departure once the train has arrived", () => {
		useOperateStore.setState({
			view: simView({ trains: [train({ arrived: true })] }),
			timetables: { 1: [{ time: "06:00", label: "start" }, splitStop] },
		});
		useOperateStore.getState().openTrainDialog("setActionReminder", 1);
		render(<TrainDialogs />);
		expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
			"06:07dep Barton",
		]);
	});

	it("saves and clears a note", () => {
		useOperateStore.setState({
			view: simView({ trains: [train({ reminder: "Old note" })] }),
			trainDialog: { kind: "setReminder", trainId: 1 },
		});
		render(<TrainDialogs />);
		const input = screen.getByDisplayValue("Old note");
		fireEvent.change(input, { target: { value: "New note" } });
		fireEvent.click(screen.getByRole("button", { name: "Save" }));
		expect(sent).toEqual([
			{ type: "setReminder", trainId: 1, reminder: "New note" },
		]);

		sent.length = 0;
		act(() => {
			useOperateStore.getState().openTrainDialog("setReminder", 1);
		});
		fireEvent.click(screen.getByRole("button", { name: "Clear" }));
		expect(sent).toEqual([{ type: "setReminder", trainId: 1, reminder: null }]);
	});

	it("shows a reminder that arrives while the dialog is open", () => {
		useOperateStore.setState({
			view: simView({ trains: [train({ reminder: "Old note" })] }),
			trainDialog: { kind: "setReminder", trainId: 1 },
		});
		render(<TrainDialogs />);
		expect(screen.getByDisplayValue("Old note")).toBeTruthy();

		fireEvent.change(screen.getByDisplayValue("Old note"), {
			target: { value: "typing" },
		});
		act(() => {
			useOperateStore.setState({
				view: simView({ trains: [train({ reminder: "Old note" })] }),
			});
		});
		expect(screen.getByDisplayValue("typing")).toBeTruthy();

		act(() => {
			useOperateStore.setState({
				view: simView({ trains: [train({ reminder: "From the train" })] }),
			});
		});
		expect(screen.getByDisplayValue("From the train")).toBeTruthy();
	});
});
