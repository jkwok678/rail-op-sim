// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AttentionLights } from "#/components/sim/operate/AttentionLights";
import { simView, trainView } from "#/lib/__tests__/test-helpers";
import { useEditorStore } from "#/store/editor-store";
import { useOperateStore } from "#/store/operate-store";

const crossing = {
	subtype: "STRAIGHTH",
	cells: [{ gx: 3, gy: 0 }],
	barriers: "down" as const,
	manual: true,
};

beforeEach(() => {
	useOperateStore.getState().reset();
	useEditorStore.setState({ flashWarnings: true });
});
afterEach(cleanup);

describe("AttentionLights", () => {
	it("shows nothing while no train needs attention", () => {
		useOperateStore.setState({ view: simView({ trains: [trainView()] }) });
		const { container } = render(<AttentionLights />);
		expect(container.firstChild).toBeNull();
	});

	it("shows a named light for each state and drops it when the state ends", () => {
		useOperateStore.setState({
			view: simView({
				trains: [
					trainView({ id: 1, status: "crashed" }),
					trainView({ id: 2, status: "spad" }),
					trainView({ id: 3, status: "waiting", wait: "buffers" }),
				],
			}),
		});
		render(<AttentionLights />);
		expect(screen.getByRole("img", { name: "Train crashed" })).toBeTruthy();
		expect(
			screen.getByRole("img", { name: "Signal passed at danger" }),
		).toBeTruthy();
		expect(
			screen.getByRole("img", { name: "Train stopped at buffers" }),
		).toBeTruthy();
		expect(screen.queryByRole("img", { name: "Train derailed" })).toBeNull();
		act(() =>
			useOperateStore.setState({
				view: simView({ trains: [trainView({ id: 2, status: "spad" })] }),
			}),
		);
		expect(screen.queryByRole("img", { name: "Train crashed" })).toBeNull();
		expect(
			screen.getByRole("img", { name: "Signal passed at danger" }),
		).toBeTruthy();
	});

	it("shows signal-stop and call-on lights apart", () => {
		useOperateStore.setState({
			view: simView({
				trains: [
					trainView({ id: 1, status: "waiting", wait: "signal" }),
					trainView({
						id: 2,
						status: "waiting",
						wait: "signal",
						callingOnAllowed: true,
					}),
				],
			}),
		});
		render(<AttentionLights />);
		expect(
			screen.getByRole("img", { name: "Train stopped at a signal" }),
		).toBeTruthy();
		expect(
			screen.getByRole("img", { name: "Train waiting to be called on" }),
		).toBeTruthy();
	});

	it("keeps the hand-lowered crossing warning and its hint", () => {
		const show = (forgotten: boolean) =>
			useOperateStore.setState({
				view: simView({ levelCrossings: [{ ...crossing, forgotten }] }),
			});
		const warning = () =>
			screen.queryByRole("img", { name: "Level crossing left down" });
		show(false);
		render(<AttentionLights />);
		expect(warning()).toBeNull();
		act(() => show(true));
		expect(warning()?.title).toContain("Click it to raise it");
		act(() => show(false));
		expect(warning()).toBeNull();
	});

	it("flashes while running, and the switch stops the flashing but keeps the lights", () => {
		useOperateStore.setState({
			view: simView({
				run: "running",
				trains: [trainView({ status: "crashed" })],
			}),
		});
		render(<AttentionLights />);
		const light = () => screen.getByRole("img", { name: "Train crashed" });
		expect(light().className).toContain("animate-pulse");
		fireEvent.click(
			screen.getByRole("button", { name: "Stop lights flashing" }),
		);
		expect(useEditorStore.getState().flashWarnings).toBe(false);
		expect(light().className).not.toContain("animate-pulse");
		fireEvent.click(screen.getByRole("button", { name: "Flash lights" }));
		expect(light().className).toContain("animate-pulse");
	});

	it("stays lit without flashing while the simulation is paused or prestart", () => {
		const trains = [trainView({ status: "crashed" })];
		useOperateStore.setState({ view: simView({ run: "running", trains }) });
		render(<AttentionLights />);
		const light = () => screen.getByRole("img", { name: "Train crashed" });
		expect(light().className).toContain("animate-pulse");
		act(() =>
			useOperateStore.setState({ view: simView({ run: "paused", trains }) }),
		);
		expect(light().className).not.toContain("animate-pulse");
		act(() =>
			useOperateStore.setState({ view: simView({ run: "prestart", trains }) }),
		);
		expect(light().className).not.toContain("animate-pulse");
	});
});
