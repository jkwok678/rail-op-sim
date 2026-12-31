// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { type ComponentType, Profiler } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AttentionLights } from "#/components/sim/operate/AttentionLights";
import { TrainContextMenu } from "#/components/sim/operate/TrainContextMenu";
import { TrainDialogs } from "#/components/sim/operate/TrainDialogs";
import { useOperateClock } from "#/hooks/useOperateClock";
import { simView, trainView } from "#/lib/__tests__/test-helpers";
import { useOperateStore } from "#/store/operate-store";

const START = 6 * 3600;

/** A moving train and a waiting one, so the view, its trains and the clock are new each time. */
const tick = (n: number) =>
	useOperateStore.getState().setView(
		simView({
			run: "running",
			time: START + n / 10,
			trains: [
				trainView({ id: 1, speedKmh: n }),
				trainView({ id: 2, status: "waiting", wait: "signal" }),
			],
		}),
	);

function rendersOver(Part: ComponentType, ticks: number): number {
	tick(0);
	const onRender = vi.fn();
	render(
		<Profiler id="part" onRender={onRender}>
			<Part />
		</Profiler>,
	);
	onRender.mockClear();
	for (let n = 1; n <= ticks; n++) act(() => tick(n));
	return onRender.mock.calls.length;
}

const Clock = () => <span>{useOperateClock().time}</span>;

beforeEach(() => useOperateStore.getState().reset());
afterEach(cleanup);

it.each([
	["the closed train menu", TrainContextMenu],
	["the closed train dialogs", TrainDialogs],
	["lights that have not changed", AttentionLights],
])("leaves %s alone while the clock runs", (_name, Part) => {
	expect(rendersOver(Part, 10)).toBe(0);
});

it("renders the clock once a second at normal speed", () => {
	expect(rendersOver(Clock, 30)).toBe(3);
});
