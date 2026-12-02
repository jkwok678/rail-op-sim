// @vitest-environment jsdom
import { parseSimTime } from "@rail-op-sim/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NumberField, TimeField } from "#/components/sim/timetable/fields";
import { expectInstance } from "#/lib/__tests__/test-helpers";

function input(label: string): HTMLInputElement {
	return expectInstance(screen.getByLabelText(label), HTMLInputElement);
}

afterEach(cleanup);

describe("TimeField", () => {
	it("shows the formatted time and follows a new value", () => {
		const onCommit = vi.fn();
		const { rerender } = render(
			<TimeField
				label="When"
				value={parseSimTime("06:30")}
				onCommit={onCommit}
			/>,
		);
		expect(input("When").value).toBe("06:30");

		fireEvent.change(input("When"), { target: { value: "06:3" } });
		expect(input("When").value).toBe("06:3");
		expect(onCommit).not.toHaveBeenCalled();

		rerender(
			<TimeField
				label="When"
				value={parseSimTime("06:30")}
				onCommit={onCommit}
			/>,
		);
		expect(input("When").value).toBe("06:3");

		rerender(
			<TimeField
				label="When"
				value={parseSimTime("07:15")}
				onCommit={onCommit}
			/>,
		);
		expect(input("When").value).toBe("07:15");
	});
});

describe("NumberField", () => {
	it("shows the number and follows a new value", () => {
		const onCommit = vi.fn();
		const { rerender } = render(
			<NumberField label="Count" value={5} onCommit={onCommit} />,
		);
		expect(input("Count").value).toBe("5");

		fireEvent.change(input("Count"), { target: { value: "" } });
		expect(input("Count").value).toBe("");
		expect(onCommit).not.toHaveBeenCalled();

		rerender(<NumberField label="Count" value={5} onCommit={onCommit} />);
		expect(input("Count").value).toBe("");

		rerender(<NumberField label="Count" value={9} onCommit={onCommit} />);
		expect(input("Count").value).toBe("9");
	});
});
