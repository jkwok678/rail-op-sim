// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RailosExportControl } from "#/components/sim/RailosExportControl";
import { exportRailosTimetable } from "#/lib/railosExport";
import { useModeStore } from "#/store/mode-store";

vi.mock("#/lib/railosExport", () => ({ exportRailosTimetable: vi.fn() }));

const button = () =>
	screen.queryByRole("button", { name: "Export for RailOS (.ttb)" });

describe("RailosExportControl", () => {
	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
		useModeStore.setState({ mode: "railway" });
	});

	it("is there only while the timetable is being edited", () => {
		const { rerender } = render(<RailosExportControl />);
		expect(button()).toBeNull();
		useModeStore.setState({ mode: "operate" });
		rerender(<RailosExportControl />);
		expect(button()).toBeNull();
	});

	it("exports, and says which railway the positions fit", () => {
		useModeStore.setState({ mode: "timetable" });
		render(<RailosExportControl />);
		const control = screen.getByRole("button", {
			name: "Export for RailOS (.ttb)",
		});
		expect(control.title).toContain("only match the original RailOS railway");
		fireEvent.click(control);
		expect(exportRailosTimetable).toHaveBeenCalledOnce();
	});
});
