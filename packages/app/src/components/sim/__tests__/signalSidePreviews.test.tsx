// @vitest-environment jsdom
import { SignalAspect } from "@rail-op-sim/shared";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
// Loaded up front: the previews import it on demand, which is slow on a busy machine.
import "#/assets/art";
import { AspectPreview } from "#/components/sim/AspectPreview";
import { TrackPreview } from "#/components/sim/TrackPreview";
import { useEditorStore } from "#/store/editor-store";

afterEach(() => {
	cleanup();
	useEditorStore.setState({ signalsOnRight: false });
});

const boxes = (host: HTMLElement): string =>
	[...host.querySelectorAll("rect")]
		.map((r) => `${r.getAttribute("x")},${r.getAttribute("y")}`)
		.join(" ");

async function drawn(host: HTMLElement): Promise<string> {
	await waitFor(() => expect(boxes(host)).not.toBe(""));
	return boxes(host);
}

it.each([
	["main", SignalAspect.FOUR_ASPECT],
	["shunt", SignalAspect.SHUNT],
])("an open %s signal preview follows the setting", async (_name, aspect) => {
	const { container } = render(
		<TrackPreview subtype="SIGNALLEFTUP" aspect={aspect} />,
	);
	const left = await drawn(container);
	act(() => useEditorStore.getState().toggleSignalsOnRight());
	await waitFor(() => expect(boxes(container)).not.toBe(left));
	act(() => useEditorStore.getState().toggleSignalsOnRight());
	await waitFor(() => expect(boxes(container)).toBe(left));
});

it("keeps the number on an aspect icon readable", async () => {
	const { container } = render(<AspectPreview filename="aspect4.svg" />);
	const left = await drawn(container);
	cleanup();
	useEditorStore.setState({ signalsOnRight: true });
	const again = render(<AspectPreview filename="aspect4.svg" />);
	expect(await drawn(again.container)).toBe(left);
});
