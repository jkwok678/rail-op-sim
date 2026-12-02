import {
	formatForDisplay,
	type RegisterableHotkey,
} from "@tanstack/react-hotkeys";

/**
 * The single source of truth for every keyboard shortcut in the editor.
 *
 * Nothing outside this file contains a literal key string. The hotkey hook binds
 * from it, the toolbar renders its badges from it, and the `?` overlay lists it —
 * so a key can never drift from what the UI says the key is. Adding a shortcut is
 * an entry here plus a case in the hook's dispatch.
 */

/** Stable identifier for a shortcut, used to look one up from a binding site. */
export const SHORTCUT_IDS = [
	"toolSelect",
	"toolAdd",
	"toolText",
	"toolLink",
	"toolSection",
	"toolDirection",
	"toggleEraseMode",
	"toggleGrid",
	"toggleLinkHighlights",
	"toggleDirections",
	"toggleTrackInfo",
	"toggleTrainInfo",
	"toggleTrainTimetable",
	"modeRailway",
	"modeTimetable",
	"modeOperate",
	"operateRunPause",
	"operateSlower",
	"operateFaster",
	"routeAuto",
	"routeAutoAll",
	"routePreferred",
	"routeUnrestricted",
	"routeCallOn",
	"routeCancel",
	"operateLog",
	"prevService",
	"nextService",
	"nextIssue",
	"moveActionUp",
	"moveActionDown",
	"zoomIn",
	"zoomOut",
	"fitToView",
	"save",
	"load",
	"undo",
	"redo",
	"escape",
	"applySection",
	"help",
] as const;

export type ShortcutId = (typeof SHORTCUT_IDS)[number];

/** Heading a shortcut is listed under in the reference overlay. */
export type ShortcutGroup =
	| "Mode"
	| "Operate"
	| "Timetable"
	| "Tools"
	| "View"
	| "Edit"
	| "File"
	| "Display"
	| "Help";

export interface Shortcut {
	id: ShortcutId;
	/** What gets registered. A string, or the object form for keys the string union rejects. */
	hotkey: RegisterableHotkey;
	/**
	 * Badge text, when `formatForDisplay` reads badly for this key. Set for the
	 * object-form hotkeys, whose formatting would show the modifier separately.
	 */
	display?: string;
	/** What the overlay row and the tooltip say the key does. */
	label: string;
	group: ShortcutGroup;
	/**
	 * Bound somewhere other than the global hook (currently only the section
	 * panel, which scopes its Enter to itself). Excluded from the global
	 * uniqueness check, since a scoped key may reuse a global one.
	 */
	scoped?: boolean;
}

export const SHORTCUTS: Record<ShortcutId, Shortcut> = {
	// Tools — digits in the order the toolbar lists them, so it reads 1-6 top to
	// bottom.
	toolSelect: {
		id: "toolSelect",
		hotkey: "1",
		label: "Select",
		group: "Tools",
	},
	// "Add", not "Add track": the same palette also places the non-track
	// elements (platform, concourse, parapet, named location, level crossing).
	toolAdd: {
		id: "toolAdd",
		hotkey: "2",
		label: "Add track or element",
		group: "Tools",
	},
	toolText: { id: "toolText", hotkey: "3", label: "Add text", group: "Tools" },
	toolLink: { id: "toolLink", hotkey: "4", label: "Link", group: "Tools" },
	toolSection: {
		id: "toolSection",
		hotkey: "5",
		label: "Set speed & length",
		group: "Tools",
	},
	toolDirection: {
		id: "toolDirection",
		hotkey: "6",
		label: "Set direction",
		group: "Tools",
	},
	toggleEraseMode: {
		id: "toggleEraseMode",
		hotkey: "E",
		label: "Erase directions (direction tool)",
		group: "Tools",
	},

	// Display toggles — plain mnemonic letters, free because the tools took the
	// digits.
	toggleGrid: {
		id: "toggleGrid",
		hotkey: "G",
		label: "Show grid",
		group: "Display",
	},
	toggleLinkHighlights: {
		id: "toggleLinkHighlights",
		hotkey: "L",
		label: "Show link highlights",
		group: "Display",
	},
	toggleDirections: {
		id: "toggleDirections",
		hotkey: "D",
		label: "Show direction arrows",
		group: "Display",
	},
	toggleTrackInfo: {
		id: "toggleTrackInfo",
		hotkey: "I",
		label: "Show track info",
		group: "Display",
	},
	toggleTrainInfo: {
		id: "toggleTrainInfo",
		hotkey: "H",
		label: "Show train info",
		group: "Display",
	},
	toggleTrainTimetable: {
		id: "toggleTrainTimetable",
		hotkey: "B",
		label: "Show train timetable",
		group: "Display",
	},

	// Modes — one key per mode rather than a toggle, so a key always lands in
	// the same place and an "operate" mode can take a letter of its own later.
	// Mnemonic letters rather than digits: the tools own those, and a mode is
	// not a tool.
	modeRailway: {
		id: "modeRailway",
		hotkey: "R",
		label: "Railway mode",
		group: "Mode",
	},
	modeTimetable: {
		id: "modeTimetable",
		hotkey: "T",
		label: "Timetable mode",
		group: "Mode",
	},
	modeOperate: {
		id: "modeOperate",
		hotkey: "O",
		label: "Operate mode",
		group: "Mode",
	},

	// Operate. Route kinds by initial — Automatic, Signal-to-signal (preferred)
	// and Unrestricted — since the tools own the digits RailOS used for them.
	operateRunPause: {
		id: "operateRunPause",
		hotkey: "P",
		label: "Run / pause the clock",
		group: "Operate",
	},
	operateSlower: {
		id: "operateSlower",
		hotkey: ",",
		label: "Slow the clock down",
		group: "Operate",
	},
	operateFaster: {
		id: "operateFaster",
		hotkey: ".",
		label: "Speed the clock up",
		group: "Operate",
	},
	routeAuto: {
		id: "routeAuto",
		hotkey: "A",
		label: "Automatic signals route",
		group: "Operate",
	},
	routeAutoAll: {
		id: "routeAutoAll",
		hotkey: "Shift+A",
		label: "Set every automatic signals route",
		group: "Operate",
	},
	routePreferred: {
		id: "routePreferred",
		hotkey: "S",
		label: "Preferred route",
		group: "Operate",
	},
	routeUnrestricted: {
		id: "routeUnrestricted",
		hotkey: "U",
		label: "Unrestricted route",
		group: "Operate",
	},
	routeCallOn: {
		id: "routeCallOn",
		hotkey: "Shift+O",
		label: "Calling-on signal",
		group: "Operate",
	},
	routeCancel: {
		id: "routeCancel",
		hotkey: "C",
		label: "Cancel routes (right-click one)",
		group: "Operate",
	},
	operateLog: {
		id: "operateLog",
		hotkey: "J",
		label: "Show performance log",
		group: "Operate",
	},

	// Timetable lists. Brackets step through services the way the left column
	// does. N jumps to the next problem in the issue list under the service on
	// screen. Alt+arrows reorder the selected action and leave the plain arrows
	// for panning the map.
	prevService: {
		id: "prevService",
		hotkey: "[",
		label: "Previous service",
		group: "Timetable",
	},
	nextService: {
		id: "nextService",
		hotkey: "]",
		label: "Next service",
		group: "Timetable",
	},
	nextIssue: {
		id: "nextIssue",
		hotkey: "N",
		label: "Next problem",
		group: "Timetable",
	},
	moveActionUp: {
		id: "moveActionUp",
		hotkey: "Alt+ArrowUp",
		label: "Move action up",
		group: "Timetable",
	},
	moveActionDown: {
		id: "moveActionDown",
		hotkey: "Alt+ArrowDown",
		label: "Move action down",
		group: "Timetable",
	},

	// View. Deliberately unmodified: Ctrl/Cmd +/-/0 are UA-level browser zoom and
	// preventDefault does not reliably cancel them, so a modified binding would
	// zoom the page *and* the canvas.
	zoomIn: { id: "zoomIn", hotkey: "=", label: "Zoom in", group: "View" },
	zoomOut: { id: "zoomOut", hotkey: "-", label: "Zoom out", group: "View" },
	fitToView: {
		id: "fitToView",
		hotkey: "F",
		label: "Fit to view",
		group: "View",
	},

	// File.
	// The current mode's document: the map in railway mode, the timetable in
	// timetable mode.
	save: { id: "save", hotkey: "Mod+S", label: "Save", group: "File" },
	load: { id: "load", hotkey: "Mod+O", label: "Load", group: "File" },

	// Edit.
	undo: { id: "undo", hotkey: "Mod+Z", label: "Undo", group: "Edit" },
	redo: { id: "redo", hotkey: "Mod+Shift+Z", label: "Redo", group: "Edit" },
	escape: {
		id: "escape",
		hotkey: "Escape",
		label: "Cancel / back out",
		group: "Edit",
	},
	applySection: {
		id: "applySection",
		hotkey: "Enter",
		label: "Apply section edit",
		group: "Edit",
		scoped: true,
	},

	// Help. The string union types Shift combos as `Shift+${NonPunctuationKey}`,
	// so "Shift+/" will not compile; the object form is the library's sanctioned
	// way out, and matches event.key === "?" directly.
	help: {
		id: "help",
		hotkey: { key: "?", shift: true },
		display: "?",
		label: "Keyboard shortcuts",
		group: "Help",
	},
};

/**
 * Registration order for the global `useHotkeys` array.
 *
 * `useHotkeys` keys each registration by its array index, so a row that
 * disappears re-registers every row after it. Always emit one row per entry here,
 * in this order, and express conditionality through `enabled` instead of
 * filtering. `applySection` is absent because the section panel binds it.
 */
export const SHORTCUT_ORDER: ShortcutId[] = [
	"toolSelect",
	"toolAdd",
	"toolText",
	"toolLink",
	"toolSection",
	"toolDirection",
	"toggleEraseMode",
	"toggleGrid",
	"toggleLinkHighlights",
	"toggleDirections",
	"toggleTrackInfo",
	"toggleTrainInfo",
	"toggleTrainTimetable",
	"modeRailway",
	"modeTimetable",
	"modeOperate",
	"operateRunPause",
	"operateSlower",
	"operateFaster",
	"routeAuto",
	"routeAutoAll",
	"routePreferred",
	"routeUnrestricted",
	"routeCallOn",
	"routeCancel",
	"operateLog",
	"prevService",
	"nextService",
	"nextIssue",
	"moveActionUp",
	"moveActionDown",
	"zoomIn",
	"zoomOut",
	"fitToView",
	"save",
	"load",
	"undo",
	"redo",
	"help",
	"escape",
];

/** Headings for the reference overlay, in the order it shows them. */
export const SHORTCUT_GROUPS: ShortcutGroup[] = [
	"Mode",
	"Operate",
	"Timetable",
	"Tools",
	"Edit",
	"View",
	"Display",
	"File",
	"Help",
];

/** The shortcuts in a group, in registry order. */
export function shortcutsInGroup(group: ShortcutGroup): Shortcut[] {
	return SHORTCUT_IDS.map((id) => SHORTCUTS[id]).filter(
		(s) => s.group === group,
	);
}

/**
 * Badge text for a shortcut — "⌘ S" on mac, "Ctrl+S" elsewhere.
 *
 * Pass `platform` to keep the result deterministic; left out, the library sniffs
 * `navigator`, which returns "linux" during SSR and mismatches on hydration.
 */
export function shortcutDisplay(
	id: ShortcutId,
	platform?: "mac" | "windows" | "linux",
): string {
	const shortcut = SHORTCUTS[id];
	if (shortcut.display) return shortcut.display;
	return formatForDisplay(shortcut.hotkey, platform ? { platform } : {});
}

/**
 * Separator handed to the formatter purely so the result can be split back
 * apart. A real one ("+" or " ") is ambiguous, because a key can *be* "-" or a
 * space; this can't collide with any key name.
 */
const SEGMENT_SEPARATOR = "\u0000";

/**
 * A shortcut's keys as separate caps — ["⌘", "S"] rather than "⌘ S" — so a combo
 * renders as one badge per key instead of a single wide one.
 */
export function shortcutKeys(
	id: ShortcutId,
	platform?: "mac" | "windows" | "linux",
): string[] {
	const shortcut = SHORTCUTS[id];
	if (shortcut.display) return [shortcut.display];
	return formatForDisplay(shortcut.hotkey, {
		...(platform ? { platform } : {}),
		separatorToken: SEGMENT_SEPARATOR,
	}).split(SEGMENT_SEPARATOR);
}

/**
 * Whether a shortcut's badge text depends on the platform.
 *
 * Any modifier does: Mod is ⌘ or Ctrl, Alt is ⌥ or Alt, and the same split
 * applies to Shift, Control, and Meta. A plain key reads the same everywhere.
 */
const PLATFORM_MODIFIERS: readonly string[] = [
	"Mod",
	"Alt",
	"Option",
	"Shift",
	"Control",
	"Ctrl",
	"Meta",
	"Command",
	"Cmd",
];

export function isPlatformDependent(id: ShortcutId): boolean {
	const { hotkey, display } = SHORTCUTS[id];
	if (display) return false;
	if (typeof hotkey !== "string") return false;
	return hotkey.split("+").some((part) => PLATFORM_MODIFIERS.includes(part));
}
