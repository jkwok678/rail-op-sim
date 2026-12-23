import { z } from "zod";
import { ZOOMED_OUT } from "#/lib/zoomConstants";

const STORAGE_KEY = "display-settings";

/** why: each default stands in for its own value only, so one that is missing or damaged does not cost the others. */
const displaySettings = z.object({
	showGrid: z.boolean().catch(true),
	showDirections: z.boolean().catch(false),
	showTrackInfo: z.boolean().catch(false),
	showTrainInfo: z.boolean().catch(false),
	showTrainTimetable: z.boolean().catch(false),
	showLongServiceRefs: z.boolean().catch(false),
	flashWarnings: z.boolean().catch(true),
	warningSound: z.boolean().catch(true),
	heatmapRedHigh: z.boolean().catch(false),
	signalsOnRight: z.boolean().catch(false),
});

/** why: not a setting, because it goes off with its tool, but it lives here where both the store and the renderer may import it. */
export type HeatmapKind = "speed" | "length";

export type DisplaySettings = z.infer<typeof displaySettings>;

export const DEFAULT_DISPLAY_SETTINGS = displaySettings.parse({});

/** why: RailOS leaves long references out of its zoomed-out view, though our headcodes stay. */
export const longServiceRefsShown = ({
	showLongServiceRefs,
	zoom,
}: Pick<DisplaySettings, "showLongServiceRefs"> & { zoom: number }): boolean =>
	showLongServiceRefs && zoom > ZOOMED_OUT;

const SETTING_NAMES = displaySettings.keyof().options;

interface SettingsStore {
	setState(settings: DisplaySettings): void;
	subscribe(
		onChange: (state: DisplaySettings, prev: DisplaySettings) => void,
	): () => void;
}

/** why: storage can be blocked, or hold something that is not JSON. Neither may stop the app from starting. */
function readSettings(): DisplaySettings {
	try {
		const stored: unknown = JSON.parse(
			localStorage.getItem(STORAGE_KEY) ?? "null",
		);
		return displaySettings.catch(DEFAULT_DISPLAY_SETTINGS).parse(stored);
	} catch {
		return DEFAULT_DISPLAY_SETTINGS;
	}
}

function writeSettings(settings: DisplaySettings): void {
	try {
		localStorage.setItem(
			STORAGE_KEY,
			JSON.stringify(displaySettings.parse(settings)),
		);
	} catch {
		// why: a setting that cannot be remembered still works until the page closes.
	}
}

/**
 * why: applied as a change, not as the store's starting state. The server
 * renders the defaults, and React compares its first render with those.
 */
export function rememberDisplaySettings(store: SettingsStore): () => void {
	if (typeof window === "undefined") return () => {};
	store.setState(readSettings());
	return store.subscribe((state, prev) => {
		if (SETTING_NAMES.some((name) => state[name] !== prev[name])) {
			writeSettings(state);
		}
	});
}
