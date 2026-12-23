// @vitest-environment jsdom
import {
	act,
	cleanup,
	fireEvent,
	render,
	screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImportWarningsNotice } from "#/components/sim/ImportWarningsNotice";
import { useImportNoticeStore } from "#/store/import-notice-store";

afterEach(() => {
	cleanup();
	useImportNoticeStore.getState().dismiss();
});

describe("ImportWarningsNotice", () => {
	it("renders nothing when the import had no warnings", () => {
		const { container } = render(<ImportWarningsNotice />);
		act(() => useImportNoticeStore.getState().show([], []));
		expect(container.firstChild).toBeNull();
	});

	it("names the files and lists what was left out until dismissed", () => {
		render(<ImportWarningsNotice />);
		act(() =>
			useImportNoticeStore
				.getState()
				.show(["Lea Valley.rly"], ["RailOS (1, 0): no equivalent; skipped."]),
		);
		expect(screen.getByRole("status").textContent).toContain(
			"Lea Valley.rly imported with 1 warning",
		);
		expect(
			screen.getByText("RailOS (1, 0): no equivalent; skipped."),
		).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
		expect(screen.queryByRole("status")).toBeNull();
	});

	it("speaks of an export when that is what lost something", () => {
		render(<ImportWarningsNotice />);
		act(() =>
			useImportNoticeStore
				.getState()
				.showExport("Sundays.ttb", ["Service 1A01 was left out."]),
		);
		expect(screen.getByRole("status").textContent).toContain(
			"Sundays.ttb exported with 1 warning: parts a RailOS file cannot hold were changed or left out.",
		);
		act(() => useImportNoticeStore.getState().show(["a.rly"], ["skipped."]));
		expect(screen.getByRole("status").textContent).toContain(
			"a.rly imported with 1 warning: parts RailOS could not hand over",
		);
	});

	it("renders repeated warning messages without key collisions", () => {
		const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			render(<ImportWarningsNotice />);
			act(() =>
				useImportNoticeStore
					.getState()
					.show(["line.rly"], ["same warning", "same warning"]),
			);
			expect(screen.getAllByText("same warning")).toHaveLength(2);
			expect(errorSpy).not.toHaveBeenCalled();
		} finally {
			errorSpy.mockRestore();
		}
	});
});
