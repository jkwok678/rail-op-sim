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
import {
	TrainContextMenu,
	trainMenuItems,
} from "#/components/sim/operate/TrainContextMenu";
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
	status: "running",
	wait: null,
	speedKmh: 50,
	segs: [],
	next: "",
	timetableIndex: 1,
	arrived: false,
	workingDone: false,
	signallerControl: false,
	signallerMode: "stop",
	canRestoreTimetable: false,
	followOnServiceRef: null,
	reminder: null,
	callingOnAllowed: false,
	failed: false,
	...over,
});

const byId = (items: ReturnType<typeof trainMenuItems>, id: string) =>
	items.find((item) => item.id === id);

const isEnabled = (items: ReturnType<typeof trainMenuItems>, id: string) =>
	byId(items, id)?.enabled;

beforeEach(() => {
	sent.length = 0;
	useOperateStore.getState().reset();
});
afterEach(cleanup);

describe("trainMenuItems", () => {
	it("enables takeControl and disables movement, join, skip, and remove while running in timetable control", () => {
		const items = trainMenuItems(train(), 4);
		expect(isEnabled(items, "takeControl")).toBe(true);
		expect(isEnabled(items, "restoreTimetable")).toBe(false);
		expect(isEnabled(items, "moveForwards")).toBe(false);
		expect(isEnabled(items, "stop")).toBe(false);
		expect(isEnabled(items, "signallerJoin")).toBe(false);
		expect(isEnabled(items, "skipActions")).toBe(false);
		expect(isEnabled(items, "becomeNewService")).toBe(false);
		expect(isEnabled(items, "setReminder")).toBe(true);
		expect(isEnabled(items, "setActionReminder")).toBe(true);
		expect(isEnabled(items, "removeTrain")).toBe(false);
	});

	it("names the free-text note and the reminder on an action apart", () => {
		const plain = trainMenuItems(train(), 4);
		expect(byId(plain, "setReminder")?.label).toBe("Set Note…");
		expect(byId(plain, "setActionReminder")?.label).toBe("Set Reminder…");
		const noted = trainMenuItems(train({ reminder: "Hold" }), 4);
		expect(byId(noted, "setReminder")?.label).toBe("Edit Note…");
	});

	it("offers a reminder on an action only under timetable control with actions to come", () => {
		const enabled = (over: Partial<TrainView>, rows = 4) =>
			isEnabled(trainMenuItems(train(over), rows), "setActionReminder");
		expect(enabled({ speedKmh: 40 })).toBe(true);
		expect(enabled({ signallerControl: true })).toBe(false);
		expect(enabled({ workingDone: true })).toBe(false);
		expect(enabled({ status: "crashed" })).toBe(false);
		expect(enabled({ timetableIndex: 4 })).toBe(false);
	});

	it("enables skipActions and becomeNewService only when stopped in timetable mode with valid targets", () => {
		const atStop = train({
			status: "dwelling",
			speedKmh: 0,
			timetableIndex: 1,
			followOnServiceRef: "2B99",
		});
		const items = trainMenuItems(atStop, 4);
		expect(isEnabled(items, "skipActions")).toBe(true);
		expect(isEnabled(items, "becomeNewService")).toBe(true);
		expect(byId(items, "becomeNewService")?.label).toBe("Become 2B99 Early…");

		// Index 2 of 4 rows only has row 3 (the finish row) after it, so skipActions is disabled.
		const beforeFinish = trainMenuItems(
			train({ status: "dwelling", speedKmh: 0, timetableIndex: 2 }),
			4,
		);
		expect(isEnabled(beforeFinish, "skipActions")).toBe(false);
	});

	it("enables passRed, signallerJoin, restoreTimetable, and removeTrain according to signaller state", () => {
		const atRed = train({
			status: "waiting",
			wait: "signal",
			speedKmh: 0,
			signallerControl: true,
			signallerMode: "stop",
			canRestoreTimetable: true,
		});
		const items = trainMenuItems(atRed, 4);
		expect(isEnabled(items, "restoreTimetable")).toBe(true);
		expect(isEnabled(items, "passRed")).toBe(true);
		expect(isEnabled(items, "stepForward")).toBe(false);
		expect(isEnabled(items, "changeDirection")).toBe(true);
		expect(isEnabled(items, "moveForwards")).toBe(true);
		expect(isEnabled(items, "removeTrain")).toBe(true);
		expect(isEnabled(items, "skipActions")).toBe(false);

		const awayFromRestore = train({
			status: "waiting",
			wait: "train",
			trainAhead: true,
			speedKmh: 0,
			signallerControl: true,
			signallerMode: "stop",
			canRestoreTimetable: false,
		});
		const joinItems = trainMenuItems(awayFromRestore, 4);
		expect(isEnabled(joinItems, "signallerJoin")).toBe(true);
		expect(isEnabled(joinItems, "restoreTimetable")).toBe(false);

		// A wreck can always be removed, even without signaller control.
		for (const status of ["crashed", "derailed"] as const) {
			const wreck = trainMenuItems(train({ status, speedKmh: 0 }), 4);
			expect(isEnabled(wreck, "removeTrain")).toBe(true);
			expect(isEnabled(wreck, "takeControl")).toBe(false);
		}
	});

	it("does not offer to move a train that has no power", () => {
		const items = trainMenuItems(
			train({
				status: "waiting",
				wait: "power",
				speedKmh: 0,
				signallerControl: true,
				signallerMode: "stop",
			}),
			4,
		);
		expect(isEnabled(items, "moveForwards")).toBe(false);
		expect(isEnabled(items, "stepForward")).toBe(false);
		expect(isEnabled(items, "changeDirection")).toBe(true);
	});

	it("offers a repair for a failed train once it stands under signaller control", () => {
		const items = (over: Partial<TrainView>) =>
			trainMenuItems(train({ failed: true, ...over }), 4);
		const held = { signallerControl: true, speedKmh: 0 };
		expect(byId(trainMenuItems(train(held), 4), "repairTrain")).toBeUndefined();
		expect(isEnabled(items({ speedKmh: 0 }), "repairTrain")).toBe(false);
		expect(isEnabled(items({ signallerControl: true }), "repairTrain")).toBe(
			false,
		);
		expect(byId(items(held), "repairTrain")).toMatchObject({
			label: "Repair Failed Train",
			enabled: true,
		});
		expect(isEnabled(items(held), "moveForwards")).toBe(false);
	});

	it("offers a join to a failed train and to its rescuer, but only right behind another train", () => {
		const held = { signallerControl: true, speedKmh: 0 };
		for (const kind of [
			{ failed: true, wait: "power" },
			{ failed: false, wait: "train" },
		] as const) {
			const join = (over: Partial<TrainView>) =>
				isEnabled(
					trainMenuItems(train({ status: "waiting", ...kind, ...over }), 4),
					"signallerJoin",
				);
			expect(join({ ...held, trainAhead: true })).toBe(true);
			expect(join(held)).toBe(false);
			expect(join({ ...held, signallerControl: false })).toBe(false);
		}
	});
});

describe("TrainContextMenu", () => {
	it("focuses the menu and clamps it using the measured height", () => {
		const previous = Object.getOwnPropertyDescriptor(
			HTMLElement.prototype,
			"offsetHeight",
		);
		Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
			configurable: true,
			get() {
				return 100;
			},
		});
		useOperateStore.setState({
			view: simView({ trains: [train()] }),
			trainMenu: { trainId: 1, screenX: 100, screenY: 700 },
		});
		render(<TrainContextMenu />);
		const menu = screen.getByRole("menu");
		expect(document.activeElement).toBe(menu);
		const top = Math.max(8, Math.min(700, window.innerHeight - 100 - 8));
		expect(menu.style.top).toBe(`${top}px`);
		if (previous)
			Object.defineProperty(HTMLElement.prototype, "offsetHeight", previous);
		else Reflect.deleteProperty(HTMLElement.prototype, "offsetHeight");
	});

	it("moves and takes focus when opened for another train while still open", () => {
		useOperateStore.setState({
			view: simView({
				trains: [train(), train({ id: 2, headcode: "2B02" })],
			}),
		});
		render(<TrainContextMenu />);
		const { openTrainMenu } = useOperateStore.getState();
		act(() => openTrainMenu(1, 100, 50));
		act(() => {
			if (document.activeElement instanceof HTMLElement) {
				document.activeElement.blur();
			}
		});
		act(() => openTrainMenu(2, 200, 60));
		const menu = screen.getByRole("menu", { name: "Controls for 2B02" });
		expect(menu.style.left).toBe("200px");
		expect(document.activeElement).toBe(menu);
	});

	it("closes on a press outside it, but not inside", () => {
		useOperateStore.setState({
			view: simView({ trains: [train()] }),
			trainMenu: { trainId: 1, screenX: 100, screenY: 50 },
		});
		render(<TrainContextMenu />);
		fireEvent.pointerDown(screen.getByRole("menu"));
		expect(screen.queryByRole("menu")).not.toBeNull();
		fireEvent.pointerDown(document.body);
		expect(screen.queryByRole("menu")).toBeNull();
	});

	it("renders all 13 items, dispatches commands/dialogs, and supports arrow-key navigation", () => {
		const t = train({
			signallerControl: true,
			signallerMode: "stop",
			speedKmh: 0,
			canRestoreTimetable: true,
		});
		useOperateStore.setState({
			view: simView({ trains: [t] }),
			timetables: {
				1: [
					{ time: "06:00", label: "start" },
					{ time: "06:02", label: "Ashfield" },
					{ time: "06:05", label: "Barton" },
					{ time: "06:10", label: "exit" },
				],
			},
			trainMenu: { trainId: 1, screenX: 100, screenY: 120 },
		});

		render(<TrainContextMenu />);
		expect(screen.getAllByRole("menuitem")).toHaveLength(13);

		const menu = screen.getByRole("menu");
		fireEvent.keyDown(menu, { key: "ArrowDown" });
		expect(document.activeElement).toBe(
			screen.getByRole("menuitem", { name: "Restore Timetable Control" }),
		);

		fireEvent.click(screen.getByRole("menuitem", { name: "Step Forward" }));
		expect(sent).toEqual([{ type: "stepForward", trainId: 1 }]);
		expect(useOperateStore.getState().trainMenu).toBeNull();

		act(() => {
			useOperateStore.getState().openTrainMenu(1, 100, 120);
		});
		fireEvent.click(screen.getByRole("menuitem", { name: "Remove Train" }));
		expect(useOperateStore.getState().trainDialog).toEqual({
			kind: "removeTrain",
			trainId: 1,
		});

		t.status = "crashed";
		t.speedKmh = 0;
		act(() => {
			useOperateStore.getState().closeTrainDialog();
			useOperateStore.getState().openTrainMenu(1, 40, 40);
		});
		fireEvent.pointerDown(screen.getByRole("menu"));
		expect(useOperateStore.getState().trainMenu).not.toBeNull();
		fireEvent.pointerDown(document.body);
		expect(useOperateStore.getState().trainMenu).toBeNull();

		act(() => {
			useOperateStore.getState().openTrainMenu(1, 40, 40);
		});
		fireEvent.click(screen.getByRole("menuitem", { name: "Remove Train" }));
		expect(sent).toEqual([
			{ type: "stepForward", trainId: 1 },
			{ type: "removeTrain", trainId: 1 },
		]);
		expect(useOperateStore.getState().trainDialog).toBeNull();
	});
});
