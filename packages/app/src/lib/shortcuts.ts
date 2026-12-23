import {
	formatForDisplay,
	type RegisterableHotkey,
} from "@tanstack/react-hotkeys";

/**
 * why: nothing outside this file contains a key string. The hook, the badges
 * and the `?` overlay all read it, so a key cannot drift from what the UI says.
 */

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
	"operateActionsDue",
	"prevService",
	"nextService",
	"nextIssue",
	"moveActionUp",
	"moveActionDown",
	"moveServiceUp",
	"moveServiceDown",
	"zoomIn",
	"zoomOut",
	"fitToView",
	"goHome",
	"setHome",
	"save",
	"load",
	"undo",
	"redo",
	"cut",
	"copy",
	"paste",
	"deleteElement",
	"deleteElementBackspace",
	"escape",
	"applySection",
	"help",
] as const;

export type ShortcutId = (typeof SHORTCUT_IDS)[number];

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
	/** why: the object form is for keys the string union rejects, such as `?`. */
	hotkey: RegisterableHotkey;
	/**
	 * why: `formatForDisplay` on an object-form hotkey shows the modifier
	 * separately, which is the wrong badge.
	 */
	display?: string;
	label: string;
	group: ShortcutGroup;
	/**
	 * why: excluded from the global uniqueness check. A scoped key (the section
	 * panel's Enter) may reuse a global one.
	 */
	scoped?: boolean;
}

export const SHORTCUTS: Record<ShortcutId, Shortcut> = {
	// why: digits follow the toolbar top to bottom, so 1-6 reads in the same order.
	toolSelect: {
		id: "toolSelect",
		hotkey: "1",
		label: "Select",
		group: "Tools",
	},
	// why: the same palette also places platforms, concourses, parapets, names and crossings.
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

	// why: mnemonic letters, because the tools already took the digits.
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

	// why: one key per mode, so a key always lands in the same place. Letters, because the tools own the digits.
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

	// why: route kinds use their initials. The tools own the digits RailOS used for them.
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
		label: "Cancel or cut routes (right-click one)",
		group: "Operate",
	},
	operateLog: {
		id: "operateLog",
		hotkey: "J",
		label: "Show performance log",
		group: "Operate",
	},
	operateActionsDue: {
		id: "operateActionsDue",
		hotkey: "K",
		label: "Show actions due",
		group: "Operate",
	},

	// why: Alt+arrows reorder, leaving the plain arrows for panning the map.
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
	moveServiceUp: {
		id: "moveServiceUp",
		hotkey: "Alt+Shift+ArrowUp",
		label: "Move service up",
		group: "Timetable",
	},
	moveServiceDown: {
		id: "moveServiceDown",
		hotkey: "Alt+Shift+ArrowDown",
		label: "Move service down",
		group: "Timetable",
	},

	// why: unmodified. Ctrl/Cmd +/-/0 are browser zoom, and preventDefault does not reliably cancel them.
	zoomIn: { id: "zoomIn", hotkey: "=", label: "Zoom in", group: "View" },
	zoomOut: { id: "zoomOut", hotkey: "-", label: "Zoom out", group: "View" },
	fitToView: {
		id: "fitToView",
		hotkey: "F",
		label: "Fit to view",
		group: "View",
	},
	goHome: {
		id: "goHome",
		hotkey: "Home",
		label: "Go to the home view",
		group: "View",
	},
	setHome: {
		id: "setHome",
		hotkey: "Shift+H",
		label: "Set the home view",
		group: "View",
	},

	// why: the current mode's document — the map in railway mode, the timetable in timetable mode.
	save: { id: "save", hotkey: "Mod+S", label: "Save", group: "File" },
	load: { id: "load", hotkey: "Mod+O", label: "Load", group: "File" },

	undo: { id: "undo", hotkey: "Mod+Z", label: "Undo", group: "Edit" },
	redo: { id: "redo", hotkey: "Mod+Shift+Z", label: "Redo", group: "Edit" },
	cut: { id: "cut", hotkey: "Mod+X", label: "Cut", group: "Edit" },
	copy: { id: "copy", hotkey: "Mod+C", label: "Copy", group: "Edit" },
	paste: { id: "paste", hotkey: "Mod+V", label: "Paste", group: "Edit" },
	// why: a Mac laptop has only Backspace, under the name Delete, so both keys do it.
	deleteElement: {
		id: "deleteElement",
		hotkey: "Delete",
		display: "Delete",
		label: "Delete selection",
		group: "Edit",
	},
	deleteElementBackspace: {
		id: "deleteElementBackspace",
		hotkey: "Backspace",
		display: "Backspace",
		label: "Delete selection",
		group: "Edit",
	},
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

	// why: the string union types Shift combos as `Shift+${NonPunctuationKey}`, so "Shift+/" will not compile. The object form matches event.key === "?".
	help: {
		id: "help",
		hotkey: { key: "?", shift: true },
		display: "?",
		label: "Keyboard shortcuts",
		group: "Help",
	},
};

/**
 * why: `useHotkeys` keys registrations by array index, so a missing row
 * re-registers every row after it. `applySection` is absent because the
 * section panel binds it.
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
	"operateActionsDue",
	"prevService",
	"nextService",
	"nextIssue",
	"moveActionUp",
	"moveActionDown",
	"moveServiceUp",
	"moveServiceDown",
	"zoomIn",
	"zoomOut",
	"fitToView",
	"goHome",
	"setHome",
	"save",
	"load",
	"undo",
	"redo",
	"cut",
	"copy",
	"paste",
	"deleteElement",
	"deleteElementBackspace",
	"help",
	"escape",
];

/** why: the order the reference overlay shows its headings. */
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

export function shortcutsInGroup(group: ShortcutGroup): Shortcut[] {
	return SHORTCUT_IDS.map((id) => SHORTCUTS[id]).filter(
		(s) => s.group === group,
	);
}

/**
 * why: pass `platform` to stay deterministic. Left out, the library sniffs
 * `navigator`, which is "linux" during SSR and mismatches on hydration.
 */
export function shortcutDisplay(
	id: ShortcutId,
	platform?: "mac" | "windows" | "linux",
): string {
	const shortcut = SHORTCUTS[id];
	if (shortcut.display) return shortcut.display;
	return formatForDisplay(shortcut.hotkey, platform ? { platform } : {});
}

/** why: a real separator ("+" or " ") is ambiguous, because a key can be "-" or a space. */
const SEGMENT_SEPARATOR = "\u0000";

/** why: one badge per key. A single string would render a combo as one wide badge. */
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

/** why: any modifier reads differently per OS. A plain key reads the same everywhere. */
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
