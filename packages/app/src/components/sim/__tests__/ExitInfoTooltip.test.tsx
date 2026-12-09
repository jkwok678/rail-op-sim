// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ExitInfoTooltip } from "#/components/sim/ExitInfoTooltip";
import { type HoveredExitInfo, useEditorStore } from "#/store/editor-store";

function show(info: HoveredExitInfo) {
	useEditorStore.setState({ hoveredExitInfo: info });
	render(<ExitInfoTooltip />);
	return screen.getByTestId("exit-info-tooltip");
}

describe("ExitInfoTooltip", () => {
	afterEach(() => {
		cleanup();
		useEditorStore.setState({ hoveredExitInfo: null });
	});

	it("renders nothing when the pointer isn't over an exit", () => {
		render(<ExitInfoTooltip />);
		expect(screen.queryByTestId("exit-info-tooltip")).toBeNull();
	});

	it("shows the next train's headcode, description and when it is due", () => {
		const tip = show({
			next: {
				headcode: "1A01",
				description: "Ashfield stopper",
				statusLabel: "Due 06:05",
			},
			screenX: 100,
			screenY: 200,
		});
		expect(tip.textContent).toContain("1A01 · Ashfield stopper");
		expect(tip.textContent).toContain("Due 06:05");
		expect(tip.style.left).toBe("114px");
		expect(tip.style.top).toBe("186px");
	});

	it("says so when no more trains are due", () => {
		const tip = show({ next: null, screenX: 0, screenY: 0 });
		expect(tip.textContent).toContain("No more trains due");
	});
});
