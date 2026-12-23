// @vitest-environment jsdom
import {
	type Action,
	FINISH_KINDS,
	INTERMEDIATE_KINDS,
	parseSimTime,
	START_KINDS,
} from "@rail-op-sim/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActionForm } from "#/components/sim/timetable/ActionForm";
import { createAction } from "#/components/sim/timetable/actionKinds";
import type { PendingCellPick } from "#/store/timetable-store";
import { defined } from "../../../../lib/__tests__/test-helpers";

const ALL_KINDS: Action["kind"][] = [
	...START_KINDS,
	...INTERMEDIATE_KINDS,
	...FINISH_KINDS,
];
const t = parseSimTime("07:15");

function ExitEditor() {
	const [action, setAction] = useState<Action>({
		kind: "finishExit",
		time: t,
		exits: [
			{ gx: 1, gy: 1 },
			{ gx: 2, gy: 2 },
		],
	});
	return (
		<ActionForm
			action={action}
			onChange={setAction}
			onPick={() => {}}
			locations={[]}
			otherRefs={[]}
			pendingPick={null}
		/>
	);
}

function renderForm(
	action: Action,
	options: {
		locations?: string[];
		otherRefs?: string[];
		selfRef?: string;
		pendingPick?: PendingCellPick | null;
	} = {},
) {
	const onChange = vi.fn<(action: Action) => void>();
	const onPick = vi.fn();
	render(
		<ActionForm
			action={action}
			onChange={onChange}
			onPick={onPick}
			locations={options.locations ?? []}
			otherRefs={options.otherRefs ?? []}
			selfRef={options.selfRef}
			pendingPick={options.pendingPick ?? null}
		/>,
	);
	return { onChange, onPick };
}

describe("ActionForm", () => {
	afterEach(cleanup);

	it.each(ALL_KINDS)("renders a form for %s", (kind) => {
		const { container } = render(
			<ActionForm
				action={createAction(kind, { time: t })}
				onChange={() => {}}
				onPick={() => {}}
				locations={["Ashfield"]}
				otherRefs={["2B01"]}
				pendingPick={null}
			/>,
		);
		expect(container.textContent).not.toBe("");
	});

	it("commits an edited time without changing the action's kind", () => {
		const { onChange } = renderForm(createAction("pass", { time: t }));
		fireEvent.change(screen.getByLabelText("Time"), {
			target: { value: "08:00" },
		});
		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({ kind: "pass", time: parseSimTime("08:00") }),
		);
	});

	it("ticks a warning on, and removes the field when it is unticked", () => {
		const { onChange } = renderForm(createAction("pass", { time: t }));
		fireEvent.click(screen.getByLabelText("Warn when this happens"));
		expect(onChange).toHaveBeenLastCalledWith(
			expect.objectContaining({ kind: "pass", warning: true }),
		);
		cleanup();
		const ticked = renderForm({
			...createAction("pass", { time: t }),
			warning: true,
		});
		const box = screen.getByLabelText("Warn when this happens");
		expect(box).toHaveProperty("checked", true);
		fireEvent.click(box);
		const [next] = defined(ticked.onChange.mock.lastCall, "onChange call");
		expect("warning" in next).toBe(false);
	});

	it.each(["finishJoin", "finishRemainHere"] as const)(
		"does not offer a warning on %s, which RailOS refuses one on",
		(kind) => {
			renderForm(createAction(kind, { time: t }), { otherRefs: ["2B01"] });
			expect(screen.queryByLabelText("Warn when this happens")).toBeNull();
		},
	);

	it("edits a stop's dwell", () => {
		const { onChange } = renderForm(createAction("stop", { time: t }));
		fireEvent.change(screen.getByLabelText("Minimum dwell (s)"), {
			target: { value: "45" },
		});
		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({ kind: "stop", minDwellSeconds: 45 }),
		);
	});

	it("shows an equal split until a share is given, and edits each", () => {
		const { onChange } = renderForm(createAction("frontSplit", { time: t }));
		const mass = screen.getByLabelText("Its share of mass (%)");
		const power = screen.getByLabelText("Its share of power (%)");
		expect([mass, power].map((f) => f.getAttribute("value"))).toEqual([
			"50",
			"50",
		]);
		fireEvent.change(mass, { target: { value: "30" } });
		expect(onChange).toHaveBeenLastCalledWith(
			expect.objectContaining({ kind: "frontSplit", massPercent: 30 }),
		);
		fireEvent.change(power, { target: { value: "0" } });
		expect(onChange).toHaveBeenLastCalledWith(
			expect.objectContaining({ kind: "frontSplit", powerPercent: 0 }),
		);
	});

	it("arms the canvas for the rear cell, and shows when it is armed", () => {
		const action = createAction("startNew", { time: t });
		const { onPick } = renderForm(action, {
			pendingPick: {
				serviceRef: "1A01",
				actionIndex: 0,
				field: "front",
			},
		});
		fireEvent.click(
			screen.getByRole("button", { name: "Pick Rear on the map" }),
		);
		expect(onPick).toHaveBeenCalledWith("rear", undefined);
		expect(
			screen.getByRole("button", { name: "Click the map to set Front" }),
		).toBeDefined();
	});

	it("keeps an edited exit on its row after an insert and a delete", () => {
		render(<ExitEditor />);
		fireEvent.change(screen.getByLabelText("Exit 2 x"), {
			target: { value: "7" },
		});
		const edited = screen.getByLabelText("Exit 2 x");
		if (!(edited instanceof HTMLInputElement)) {
			throw new Error("expected Exit 2 x to be an input");
		}
		expect(edited.value).toBe("7");

		fireEvent.click(screen.getByRole("button", { name: "Add an exit" }));
		expect(screen.getByLabelText("Exit 2 x")).toBe(edited);
		expect(edited.value).toBe("7");

		fireEvent.click(screen.getByRole("button", { name: "Remove exit 1" }));
		const remaining = screen.getByLabelText("Exit 1 x");
		expect(remaining).toBe(edited);
		expect(edited.value).toBe("7");
		const added = screen.getByLabelText("Exit 2 x");
		if (!(added instanceof HTMLInputElement)) {
			throw new Error("expected Exit 2 x to be an input");
		}
		expect(added.value).toBe("0");
	});

	it("adds, picks and removes exits by position", () => {
		const action: Action = {
			kind: "finishExit",
			time: t,
			exits: [
				{ gx: 1, gy: 1 },
				{ gx: 2, gy: 2 },
			],
		};
		const { onChange, onPick } = renderForm(action);

		fireEvent.click(screen.getByRole("button", { name: "Remove exit 1" }));
		expect(onChange).toHaveBeenLastCalledWith({
			...action,
			exits: [{ gx: 2, gy: 2 }],
		});

		fireEvent.click(screen.getByRole("button", { name: /Add an exit/ }));
		expect(onChange).toHaveBeenLastCalledWith({
			...action,
			exits: [...action.exits, { gx: 0, gy: 0 }],
		});

		fireEvent.change(screen.getByLabelText("Exit 2 x"), {
			target: { value: "7" },
		});
		expect(onChange).toHaveBeenLastCalledWith({
			...action,
			exits: [
				{ gx: 1, gy: 1 },
				{ gx: 7, gy: 2 },
			],
		});

		fireEvent.click(
			screen.getByRole("button", { name: "Pick Exit 2 on the map" }),
		);
		expect(onPick).toHaveBeenCalledWith("exit", 1);
	});

	it("asks a shuttle for its feeder and the service it alternates with", () => {
		renderForm(createAction("startShuttle", { time: t, otherRef: "2B01" }), {
			otherRefs: ["2B01"],
		});
		expect(screen.getByLabelText("From feeder service")).toBeDefined();
		expect(screen.getByLabelText("Shuttle partner")).toBeDefined();
	});

	it("offers selfRef for shuttle partner fields without offering it for feeder or next service", () => {
		Element.prototype.scrollIntoView = vi.fn();
		const { onChange } = renderForm(createAction("startShuttle", { time: t }), {
			otherRefs: ["2B01"],
			selfRef: "1S01",
		});
		fireEvent.click(screen.getByLabelText("Shuttle partner"));
		fireEvent.click(screen.getByRole("option", { name: "1S01" }));
		expect(onChange).toHaveBeenCalledWith(
			expect.objectContaining({ kind: "startShuttle", otherRef: "1S01" }),
		);

		fireEvent.click(screen.getByLabelText("From feeder service"));
		expect(screen.queryByRole("option", { name: "1S01" })).toBeNull();
		expect(screen.getByRole("option", { name: "2B01" })).toBeDefined();
	});

	it("explains an empty reference list instead of offering nothing", () => {
		renderForm(createAction("joinedBy", { time: t }));
		expect(
			screen.getByText("No other services to refer to yet."),
		).toBeDefined();
	});

	it("keeps a location the railway no longer has, marked invalid", () => {
		renderForm(createAction("pass", { time: t, location: "Gone" }), {
			locations: ["Ashfield"],
		});
		expect(screen.getByLabelText("Location").getAttribute("aria-invalid")).toBe(
			"true",
		);
	});
});
