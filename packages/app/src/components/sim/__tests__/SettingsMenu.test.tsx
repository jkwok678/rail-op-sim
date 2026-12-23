// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SettingsMenu } from "#/components/sim/SettingsMenu";
import { useEditorStore } from "#/store/editor-store";

describe("SettingsMenu", () => {
	beforeEach(() =>
		useEditorStore.setState({
			saveFormat: "json",
			showTrackInfo: false,
			showTrainInfo: false,
			showTrainTimetable: false,
		}),
	);
	afterEach(cleanup);

	it("lets the user pick YAML as the save encoding", () => {
		render(<SettingsMenu />);
		fireEvent.click(screen.getByRole("button", { name: "Settings" }));
		fireEvent.click(screen.getByRole("menuitemradio", { name: "YAML" }));
		expect(useEditorStore.getState().saveFormat).toBe("yaml");
	});

	it("switches the warning sound off and on", () => {
		useEditorStore.setState({ warningSound: true });
		render(<SettingsMenu />);
		fireEvent.click(screen.getByRole("button", { name: "Settings" }));
		const item = screen.getByRole("menuitemcheckbox", {
			name: "Warning sound",
		});
		expect(item.getAttribute("aria-checked")).toBe("true");
		fireEvent.click(item);
		expect(useEditorStore.getState().warningSound).toBe(false);
	});

	it("switches long service references on and off", () => {
		useEditorStore.setState({ showLongServiceRefs: false });
		render(<SettingsMenu />);
		fireEvent.click(screen.getByRole("button", { name: "Settings" }));
		const item = screen.getByRole("menuitemcheckbox", {
			name: "Long service references",
		});
		expect(item.getAttribute("aria-checked")).toBe("false");
		fireEvent.click(item);
		expect(useEditorStore.getState().showLongServiceRefs).toBe(true);
		fireEvent.click(item);
		expect(useEditorStore.getState().showLongServiceRefs).toBe(false);
	});

	it("switches signals to the right of the track, off to begin with", () => {
		render(<SettingsMenu />);
		fireEvent.click(screen.getByRole("button", { name: "Settings" }));
		const item = screen.getByRole("menuitemcheckbox", {
			name: "Signals on the right",
		});
		expect(item.getAttribute("aria-checked")).toBe("false");
		fireEvent.click(item);
		expect(item.getAttribute("aria-checked")).toBe("true");
		fireEvent.click(item);
		expect(useEditorStore.getState().signalsOnRight).toBe(false);
	});

	it("toggles Show track info, Show train info, and Show train timetable", () => {
		render(<SettingsMenu />);
		fireEvent.click(screen.getByRole("button", { name: "Settings" }));

		fireEvent.click(
			screen.getByRole("menuitemcheckbox", { name: /Show track info/ }),
		);
		expect(useEditorStore.getState().showTrackInfo).toBe(true);

		fireEvent.click(
			screen.getByRole("menuitemcheckbox", { name: /Show train info/ }),
		);
		expect(useEditorStore.getState().showTrainInfo).toBe(true);

		fireEvent.click(
			screen.getByRole("menuitemcheckbox", { name: /Show train timetable/ }),
		);
		expect(useEditorStore.getState().showTrainTimetable).toBe(true);
	});

	it("swaps the ends of the heatmaps", () => {
		useEditorStore.setState({ heatmapRedHigh: false });
		render(<SettingsMenu />);
		fireEvent.click(screen.getByRole("button", { name: "Settings" }));
		fireEvent.click(
			screen.getByRole("menuitemcheckbox", { name: "Heatmaps: red is high" }),
		);
		expect(useEditorStore.getState().heatmapRedHigh).toBe(true);
	});
});
