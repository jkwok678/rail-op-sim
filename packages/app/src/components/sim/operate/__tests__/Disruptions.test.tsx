// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

beforeEach(() => {
	sent.length = 0;
	useOperateStore.getState().reset();
	useOperateStore.setState({
		status: "ready",
		view: simView({ disruptions: { delays: "minor" } }),
	});
});
afterEach(cleanup);

const open = () => {
	render(<Disruptions />);
	fireEvent.click(screen.getByRole("button", { name: "Show disruptions" }));
};
const level = (name: string) =>
	expectInstance(screen.getByRole("radio", { name }), HTMLButtonElement);

describe("Disruptions", () => {
	it("is closed at first", () => {
		render(<Disruptions />);
		expect(screen.queryByRole("region")).toBeNull();
	});

	it("shows how often trains are delayed, and changes it", () => {
		open();
		expect(level("Minor").getAttribute("aria-checked")).toBe("true");
		expect(level("None").getAttribute("aria-checked")).toBe("false");
		fireEvent.click(level("Major"));
		expect(sent).toEqual([{ type: "setDelayMode", mode: "major" }]);
	});

	it("cannot be changed once the session has failed", () => {
		useOperateStore.setState({ status: "error", error: "boom" });
		open();
		expect(level("Major").disabled).toBe(true);
	});
});
