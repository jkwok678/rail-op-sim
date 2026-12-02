// @vitest-environment jsdom
import { createEmptyTimetable, parseSimTime } from "@rail-op-sim/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import { PlacementController } from "#/editor/PlacementController";
import { clearTimetable, newRailway } from "#/lib/documentActions";
import { useTimetableStore } from "#/store/timetable-store";
import { defined } from "./test-helpers";

let loadFromData: ReturnType<typeof mountPlacementController>["loadFromData"];

/** A timetable with one (not necessarily valid) service in it. */
function busyTimetable() {
	return {
		...createEmptyTimetable(parseSimTime("06:00")),
		services: [{ ref: "1A01", actions: [] }],
	};
}

describe("new / clear", () => {
	beforeEach(() => {
		loadFromData = mountPlacementController().loadFromData;
		useTimetableStore.setState({
			timetable: busyTimetable(),
			selectedServiceRef: "1A01",
			loadError: "old error",
		});
	});

	afterEach(() => {
		loadFromData.mockReset();
		PlacementController.instance = null;
		useTimetableStore.setState({
			timetable: createEmptyTimetable(),
			selectedServiceRef: null,
			loadError: null,
		});
	});

	it("clearTimetable empties the timetable and leaves the map alone", () => {
		clearTimetable();
		const s = useTimetableStore.getState();
		expect(s.timetable.services).toEqual([]);
		expect(s.selectedServiceRef).toBeNull();
		expect(s.loadError).toBeNull();
		expect(loadFromData).not.toHaveBeenCalled();
	});

	it("newRailway loads an empty map and empties the timetable", () => {
		newRailway();
		expect(loadFromData).toHaveBeenCalledOnce();
		const [data] = defined(loadFromData.mock.calls[0], "calls[0]");
		expect(data.tracks).toEqual([]);
		expect(data.texts).toEqual([]);
		expect(useTimetableStore.getState().timetable.services).toEqual([]);
	});

	it("newRailway does nothing before the controller exists", () => {
		PlacementController.instance = null;
		newRailway();
		expect(useTimetableStore.getState().timetable.services).toHaveLength(1);
	});
});
