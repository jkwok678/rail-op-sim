// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import {
	DEFAULT_DISPLAY_SETTINGS,
	type DisplaySettings,
	longServiceRefsShown,
	rememberDisplaySettings,
} from "#/lib/displaySettings";
import { DEFAULT_ZOOM, ZOOMED_OUT } from "#/lib/zoomConstants";

const KEY = "display-settings";

const open = () => {
	const store = createStore<DisplaySettings & { zoom: number }>(() => ({
		...DEFAULT_DISPLAY_SETTINGS,
		zoom: 1,
	}));
	return { store, stop: rememberDisplaySettings(store) };
};

const shown = () => {
	const { zoom: _, ...settings } = open().store.getState();
	return settings;
};

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	localStorage.clear();
});

describe("rememberDisplaySettings", () => {
	it("starts with the defaults when nothing is stored", () => {
		expect(shown()).toEqual(DEFAULT_DISPLAY_SETTINGS);
	});

	it("brings changed settings back the next time", () => {
		const { store } = open();
		store.setState({ showGrid: false, showDirections: true });
		expect(shown()).toEqual({
			...DEFAULT_DISPLAY_SETTINGS,
			showGrid: false,
			showDirections: true,
		});
	});

	it("stores only the settings, and only when one changes", () => {
		const { store } = open();
		store.setState({ zoom: 2 });
		expect(localStorage.getItem(KEY)).toBeNull();
		store.setState({ showGrid: false });
		expect(JSON.parse(localStorage.getItem(KEY) ?? "")).toEqual({
			...DEFAULT_DISPLAY_SETTINGS,
			showGrid: false,
		});
	});

	it("leaves the store's starting state alone, which the server rendered", () => {
		localStorage.setItem(KEY, JSON.stringify({ showGrid: false }));
		const { store } = open();
		expect(store.getState().showGrid).toBe(false);
		expect(store.getInitialState().showGrid).toBe(true);
	});

	it("remembers that the warning lights were told to stop flashing", () => {
		expect(DEFAULT_DISPLAY_SETTINGS.flashWarnings).toBe(true);
		const { store } = open();
		store.setState({ flashWarnings: false });
		expect(shown().flashWarnings).toBe(false);
	});

	it("remembers the warning sound switch, on by default", () => {
		expect(DEFAULT_DISPLAY_SETTINGS.warningSound).toBe(true);
		const { store } = open();
		store.setState({ warningSound: false });
		expect(shown().warningSound).toBe(false);
	});

	it("remembers the long service references, off by default", () => {
		expect(DEFAULT_DISPLAY_SETTINGS.showLongServiceRefs).toBe(false);
		const { store } = open();
		store.setState({ showLongServiceRefs: true });
		expect(shown().showLongServiceRefs).toBe(true);
	});

	it.each([
		[true, DEFAULT_ZOOM, true],
		[true, ZOOMED_OUT, false],
		[false, DEFAULT_ZOOM, false],
	])(
		"with long service references %s at zoom %d, shows them: %s",
		(showLongServiceRefs, zoom, expected) => {
			expect(longServiceRefsShown({ showLongServiceRefs, zoom })).toBe(
				expected,
			);
		},
	);

	it("remembers signals on the right, off by default", () => {
		expect(DEFAULT_DISPLAY_SETTINGS.signalsOnRight).toBe(false);
		const { store } = open();
		store.setState({ signalsOnRight: true });
		expect(shown().signalsOnRight).toBe(true);
	});

	it("keeps the good values when one is damaged or missing", () => {
		localStorage.setItem(
			KEY,
			JSON.stringify({ showGrid: "no", showTrackInfo: true }),
		);
		expect(shown()).toEqual({
			...DEFAULT_DISPLAY_SETTINGS,
			showTrackInfo: true,
		});
	});

	it.each(["not json", "null", "7", "[]"])(
		"falls back to the defaults when it holds %s",
		(stored) => {
			localStorage.setItem(KEY, stored);
			expect(shown()).toEqual(DEFAULT_DISPLAY_SETTINGS);
		},
	);

	it("still changes settings when storage is blocked", () => {
		const blocked = () => {
			throw new DOMException("blocked", "SecurityError");
		};
		vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
		const { store } = open();
		store.setState({ showGrid: false });
		expect(store.getState().showGrid).toBe(false);
	});

	it("does nothing on the server", () => {
		vi.stubGlobal("window", undefined);
		const { store } = open();
		store.setState({ showGrid: false });
		expect(localStorage.getItem(KEY)).toBeNull();
	});

	it("remembers which end of a heatmap is red, the low one by default", () => {
		expect(DEFAULT_DISPLAY_SETTINGS.heatmapRedHigh).toBe(false);
		const { store } = open();
		store.setState({ heatmapRedHigh: true });
		expect(shown().heatmapRedHigh).toBe(true);
	});
});
