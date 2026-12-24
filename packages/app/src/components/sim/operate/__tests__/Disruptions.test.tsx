// @vitest-environment jsdom
import type { SimView } from "@rail-op-sim/shared";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Disruptions } from "#/components/sim/operate/Disruptions";
import { expectInstance, simView } from "#/lib/__tests__/test-helpers";
import { useOperateStore } from "#/store/operate-store";

const sent = vi.hoisted((): unknown[] => []);
vi.mock("#/store/sim-bridge", () => ({
	simCommand: async (cmd: unknown) => {
		sent.push(cmd);
		return { ok: true };
	},
}));

const HOURS = "Hours between failures of a train";
const OFF: SimView["disruptions"] = {
	delays: "none",
	trainFailureHours: 0,
	failures: "none",
};

function open(
	run: SimView["run"],
	disruptions: Partial<SimView["disruptions"]>,
) {
	useOperateStore.setState({
		view: simView({ run, disruptions: { ...OFF, ...disruptions } }),
	});
	render(<Disruptions />);
	fireEvent.click(screen.getByRole("button", { name: "Show disruptions" }));
}
const level = (name: string, setting = "Random delays") =>
	expectInstance(
		within(screen.getByRole("radiogroup", { name: setting })).getByRole(
			"radio",
			{ name },
		),
		HTMLButtonElement,
	);

beforeEach(() => {
	sent.length = 0;
	useOperateStore.getState().reset();
	useOperateStore.setState({ status: "ready", view: simView() });
});
afterEach(cleanup);

describe("Disruptions", () => {
	it("is closed at first", () => {
		render(<Disruptions />);
		expect(screen.queryByRole("region")).toBeNull();
	});

	it("shows how often trains are delayed, and changes it", () => {
		open("running", { delays: "minor" });
		expect(level("Minor").getAttribute("aria-checked")).toBe("true");
		expect(level("None").getAttribute("aria-checked")).toBe("false");
		fireEvent.click(level("Major"));
		expect(sent).toEqual([{ type: "setDelayMode", mode: "major" }]);
	});

	it("shows how often track fails, apart from the delays, and changes it", () => {
		open("running", { failures: "moderate" });
		const failures = "Random failures";
		expect(level("Moderate", failures).ariaChecked).toBe("true");
		expect(level("None").ariaChecked).toBe("true");
		fireEvent.click(level("Minor", failures));
		expect(sent).toEqual([{ type: "setFailureMode", mode: "minor" }]);
	});

	it("cannot be changed once the session has failed", () => {
		useOperateStore.setState({ status: "error", error: "boom" });
		open("paused", {});
		expect(level("Major").disabled).toBe(true);
		expect(level("Major", "Random failures").disabled).toBe(true);
	});

	it("takes the hours before the start, whole numbers only", () => {
		open("prestart", {});
		const box = expectInstance(screen.getByLabelText(HOURS), HTMLInputElement);
		fireEvent.change(box, { target: { value: "2x4" } });
		expect(box.value).toBe("24");
		fireEvent.change(box, { target: { value: "" } });
		expect(sent).toEqual([
			{ type: "setTrainFailureRate", hours: 24 },
			{ type: "setTrainFailureRate", hours: 0 },
		]);
	});

	it("only shows the hours once the clock has started", () => {
		open("running", { trainFailureHours: 24 });
		expect(screen.queryByRole("textbox")).toBeNull();
		expect(screen.getByText("24")).toBeTruthy();
	});

	it("leaves the hours out once started with none", () => {
		open("paused", {});
		expect(screen.queryByText(HOURS)).toBeNull();
	});
});
