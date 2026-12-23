// @vitest-environment jsdom
import type { TimetableIssue } from "@rail-op-sim/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TimetableExportControl } from "#/components/sim/TimetableExportControl";
import {
	exportTimetableSpreadsheet,
	exportTimetableTextList,
} from "#/lib/timetableExport";
import { useModeStore } from "#/store/mode-store";
import { useTimetableStore } from "#/store/timetable-store";

vi.mock("#/lib/timetableExport", () => ({
	exportTimetableSpreadsheet: vi.fn(),
	exportTimetableTextList: vi.fn(),
}));

const EXPORTS = [
	{ name: "Export as a text list (.txt)", run: exportTimetableTextList },
	{ name: "Export as a spreadsheet (.csv)", run: exportTimetableSpreadsheet },
];
const before = useTimetableStore.getState().timetable;
const fault: TimetableIssue = {
	severity: "error",
	code: "test",
	message: "Wrong.",
};

function setTimetable(refs: string[], issues: TimetableIssue[] = []) {
	useTimetableStore.setState({
		timetable: {
			...before,
			services: refs.map((ref) => ({ ref, actions: [] })),
		},
		issues,
	});
}

describe("TimetableExportControl", () => {
	beforeEach(() => useModeStore.setState({ mode: "timetable" }));

	afterEach(() => {
		cleanup();
		vi.clearAllMocks();
		useModeStore.setState({ mode: "railway" });
		useTimetableStore.setState({ timetable: before, issues: [] });
	});

	it.each(["railway", "operate"] as const)(
		"is not there in %s mode",
		(mode) => {
			useModeStore.setState({ mode });
			render(<TimetableExportControl />);
			expect(screen.queryByRole("button")).toBeNull();
		},
	);

	it.each(EXPORTS)(
		"exports only what was asked for: $name",
		({ name, run }) => {
			setTimetable(["1A01"], [{ ...fault, severity: "warning" }]);
			render(<TimetableExportControl />);
			fireEvent.click(screen.getByRole("button", { name }));
			for (const other of EXPORTS) {
				expect(other.run).toHaveBeenCalledTimes(other.run === run ? 1 : 0);
			}
		},
	);

	it.each([
		["Write a timetable first", [], []],
		["Fix the timetable's errors first", ["1A01"], [fault]],
	])("does nothing, and says why: %s", (reason, refs, issues) => {
		setTimetable(refs, issues);
		render(<TimetableExportControl />);
		for (const { name, run } of EXPORTS) {
			const button = screen.getByRole("button", { name });
			expect(button.getAttribute("aria-disabled")).toBe("true");
			expect(button.title).toContain(reason);
			fireEvent.click(button);
			expect(run).not.toHaveBeenCalled();
		}
	});
});
