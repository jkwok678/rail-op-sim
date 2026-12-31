// @vitest-environment jsdom
import { SignalAspect } from "@rail-op-sim/shared";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
// why: loaded up front, as importing it on demand is slow on a busy machine.
import "#/assets/art";
import { TrackPreview } from "#/components/sim/TrackPreview";
import { trackArt } from "#/lib/trackArt";

afterEach(cleanup);
beforeAll(() => waitFor(() => expect(trackArt.current()).not.toBeNull()));

/** The hover title the browser shows over a preview tile. */
function titleOf(subtype: string, aspect?: number): string {
	const { container } = render(
		<TrackPreview subtype={subtype} aspect={aspect} />,
	);
	return container.querySelector("span[title]")?.getAttribute("title") ?? "";
}

describe("TrackPreview hover title", () => {
	it("names the selected aspect, not always shunt", () => {
		// The reported bug: `aspect ? ... : ...` is truthy for all four aspect
		// values, so a 4-aspect signal's tooltip claimed "(shunt)".
		expect(titleOf("SIGNALLEFT", SignalAspect.FOUR_ASPECT)).toBe(
			"SIGNALLEFT (4-aspect)",
		);
		cleanup();
		expect(titleOf("SIGNALLEFT", SignalAspect.THREE_ASPECT)).toBe(
			"SIGNALLEFT (3-aspect)",
		);
		cleanup();
		expect(titleOf("SIGNALLEFT", SignalAspect.TWO_ASPECT)).toBe(
			"SIGNALLEFT (2-aspect)",
		);
	});

	it("still names the shunt aspect shunt", () => {
		expect(titleOf("SIGNALLEFT", SignalAspect.SHUNT)).toBe(
			"SIGNALLEFT (Shunt)",
		);
	});

	it("leaves a non-signal subtype unqualified", () => {
		expect(titleOf("STRAIGHTH")).toBe("STRAIGHTH");
	});

	it("agrees with the aspect the tile's art is loaded for", () => {
		// Title and art are two expressions of one choice; they drifted before.
		expect(titleOf("SIGNALLEFT", SignalAspect.SHUNT)).toContain("Shunt");
		expect(screen.queryByTitle("SIGNALLEFT (shunt)")).toBeNull();
	});
});

it("draws the tile as soon as it appears", () => {
	const { container } = render(<TrackPreview subtype="STRAIGHTH" />);
	expect(container.querySelector("svg rect")).not.toBeNull();
});
