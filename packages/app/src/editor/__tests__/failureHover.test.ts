// @vitest-environment jsdom
import type { FailureView } from "@rail-op-sim/shared";
import { afterEach, beforeEach, expect, it } from "vitest";
import { mountPlacementController } from "#/editor/__tests__/mountController";
import { resetStores } from "#/editor/tools/__tests__/toolHarness";
import { lineMap } from "#/host/__tests__/fixture";
import { simView } from "#/lib/__tests__/test-helpers";
import { useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";

const FAILED: FailureView = {
	gx: 2,
	gy: 0,
	kind: "points",
	repair: "underHalfHour",
};

let canvas: HTMLCanvasElement;
let detach: () => void;
let load: () => void;

const hover = (gx: number) =>
	canvas.dispatchEvent(
		new MouseEvent("pointermove", { clientX: gx * 32, clientY: 0 }),
	);
const show = (failures: FailureView[]) =>
	useOperateStore.setState({ view: simView({ failures }) });
const text = () => useEditorStore.getState().hoveredFailureInfo?.text ?? null;

beforeEach(() => {
	resetStores();
	useOperateStore.getState().reset();
	useModeStore.setState({ mode: "operate" });
	useEditorStore.setState({
		showTrackInfo: false,
		showTrainInfo: false,
		showTrainTimetable: false,
	});
	const mounted = mountPlacementController();
	canvas = mounted.canvas;
	mounted.controller.attach();
	detach = () => mounted.controller.detach();
	load = () => void mounted.controller.loadFromData(lineMap());
});
afterEach(() => {
	detach();
	useOperateStore.getState().reset();
	useModeStore.setState({ mode: "railway" });
});

it("tells of a failure under the pointer with every tooltip switched off", () => {
	show([FAILED]);
	hover(1);
	expect(text()).toBeNull();
	hover(2);
	expect(text()).toBe("Points failed. Repair time 30 minutes or less.");
	hover(3);
	expect(text()).toBeNull();
});

it("follows a failure, its repair time and its repair under a still pointer", () => {
	show([]);
	hover(2);
	show([{ ...FAILED, repair: "unknown" }]);
	expect(text()).toBe("Points failed. Repair time not yet known.");
	show([FAILED]);
	expect(text()).toBe("Points failed. Repair time 30 minutes or less.");
	show([]);
	expect(text()).toBeNull();
});

it("goes when the pointer leaves the map, and outside operate mode", () => {
	show([FAILED]);
	hover(2);
	canvas.dispatchEvent(new MouseEvent("pointerleave"));
	expect(text()).toBeNull();
	hover(2);
	expect(text()).not.toBeNull();
	useModeStore.setState({ mode: "railway" });
	expect(text()).toBeNull();
	hover(2);
	expect(text()).toBeNull();
});

it("shows beside what is due at an exit, which has a tooltip of its own", () => {
	load();
	useEditorStore.setState({ showTrainInfo: true });
	useOperateStore.setState({
		view: simView({
			failures: [FAILED],
			arrivals: [
				{ gx: 0, gy: 0, headcode: "1A01", description: "", due: 21_600 },
			],
		}),
	});
	const exit = () => useEditorStore.getState().hoveredExitInfo;
	hover(0);
	expect(exit()?.next?.headcode).toBe("1A01");
	expect(text()).toBeNull();
	hover(2);
	expect(exit()).toBeNull();
	expect(text()).toBe("Points failed. Repair time 30 minutes or less.");
});
