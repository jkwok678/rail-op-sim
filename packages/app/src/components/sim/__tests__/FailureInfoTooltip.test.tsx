// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { FailureInfoTooltip } from "#/components/sim/FailureInfoTooltip";
import { useEditorStore } from "#/store/editor-store";

afterEach(() => {
	cleanup();
	useEditorStore.setState({ hoveredFailureInfo: null });
});

it("shows only while the pointer is over something that has failed", () => {
	const { rerender } = render(<FailureInfoTooltip />);
	expect(screen.queryByTestId("failure-info-tooltip")).toBeNull();
	useEditorStore.setState({
		hoveredFailureInfo: { text: "Points failed.", screenX: 100, screenY: 200 },
	});
	rerender(<FailureInfoTooltip />);
	const tip = screen.getByTestId("failure-info-tooltip");
	expect(tip.textContent).toBe("Points failed.");
	expect(tip.style.left).toBe("114px");
});
