import { describe, expect, it } from "vitest";
import { liveShortcuts, type ShortcutGateState } from "#/lib/shortcutGates";

const state = (
	overrides: Partial<ShortcutGateState> = {},
): ShortcutGateState => ({
	mode: "railway",
	tool: "select",
	elementSelected: false,
	areaSelected: false,
	pieceHeld: false,
	canUndo: true,
	canRedo: true,
	railwayConnected: true,
	editDialogOpen: false,
	shortcutsOpen: false,
	timetableCanStep: false,
	timetableCanMoveUp: false,
	timetableCanMoveDown: false,
	timetableCanNextIssue: false,
	timetableCanCopyService: false,
	timetableCanPasteService: false,
	timetableCanMoveServiceUp: false,
	timetableCanMoveServiceDown: false,
	timetablePicking: false,
	...overrides,
});

describe("liveShortcuts", () => {
	it("leaves the railway tools live while editing the railway", () => {
		const live = liveShortcuts(state());
		expect(live.toolAdd).toBe(true);
		expect(live.toolDirection).toBe(true);
		expect(live.undo).toBe(true);
		expect(live.toggleGrid).toBe(true);
	});

	it("takes every map edit off the keyboard outside railway mode", () => {
		const live = liveShortcuts(state({ mode: "timetable" }));
		expect(live.toolAdd).toBe(false);
		expect(live.toolLink).toBe(false);
		expect(live.modeRailway).toBe(true);
	});

	it("offers undo and redo in both editors, when there is a step to take", () => {
		for (const mode of ["railway", "timetable"] as const) {
			const live = liveShortcuts(state({ mode, canRedo: false }));
			expect(live.undo, mode).toBe(true);
			expect(live.redo, mode).toBe(false);
		}
	});

	it("holds back the direction tool until the railway is joined", () => {
		expect(
			liveShortcuts(state({ railwayConnected: false })).toolDirection,
		).toBe(false);
	});

	it("offers erase mode only with the direction tool in hand", () => {
		expect(liveShortcuts(state()).toggleEraseMode).toBe(false);
		expect(liveShortcuts(state({ tool: "direction" })).toggleEraseMode).toBe(
			true,
		);
	});

	it("offers Delete only for a selected element or area, in railway mode, with no overlay", () => {
		const deletes = (overrides: Partial<ShortcutGateState>) => {
			const live = liveShortcuts(state(overrides));
			return [live.deleteElement, live.deleteElementBackspace];
		};
		expect(deletes({})).toEqual([false, false]);
		expect(deletes({ elementSelected: true })).toEqual([true, true]);
		expect(deletes({ areaSelected: true })).toEqual([true, true]);
		for (const blocked of [
			{ mode: "timetable" },
			{ mode: "operate" },
			{ shortcutsOpen: true },
			{ editDialogOpen: true },
			{ documentsLocked: true },
		] satisfies Partial<ShortcutGateState>[]) {
			for (const selection of [
				{ elementSelected: true },
				{ areaSelected: true },
			]) {
				expect(deletes({ ...selection, ...blocked })).toEqual([false, false]);
			}
		}
	});

	it("offers cut and copy for a selected area, and paste at any time, in railway mode with no overlay", () => {
		const keys = (overrides: Partial<ShortcutGateState>) => {
			const { cut, copy, paste } = liveShortcuts(state(overrides));
			return [cut, copy, paste];
		};
		expect(keys({})).toEqual([false, false, true]);
		expect(keys({ elementSelected: true })).toEqual([false, false, true]);
		expect(keys({ areaSelected: true })).toEqual([true, true, true]);
		for (const blocked of [
			{ mode: "timetable" },
			{ mode: "operate" },
			{ shortcutsOpen: true },
			{ editDialogOpen: true },
			{ documentsLocked: true },
		] satisfies Partial<ShortcutGateState>[]) {
			expect(keys({ areaSelected: true, ...blocked })).toEqual([
				false,
				false,
				false,
			]);
		}
	});

	it("holds back Delete while a piece is held", () => {
		const live = liveShortcuts(state({ areaSelected: true, pieceHeld: true }));
		expect(live.deleteElement).toBe(false);
		expect(live.deleteElementBackspace).toBe(false);
	});

	it("goes home from any mode, but sets home only in railway mode", () => {
		for (const mode of ["railway", "timetable", "operate"] as const) {
			const live = liveShortcuts(state({ mode }));
			expect(live.goHome, mode).toBe(true);
			expect(live.setHome, mode).toBe(mode === "railway");
		}
		for (const blocked of [
			{ shortcutsOpen: true },
			{ editDialogOpen: true },
			{ documentsLocked: true },
		] satisfies Partial<ShortcutGateState>[]) {
			const live = liveShortcuts(state(blocked));
			expect([live.goHome, live.setHome]).toEqual([false, false]);
		}
	});

	it("leaves a gated mode's key live so the refusal reaches the notice", () => {
		const live = liveShortcuts(state());
		expect(live.modeTimetable).toBe(true);
		expect(live.modeOperate).toBe(true);
	});

	it("silences single keys behind the shortcuts overlay, except the one that closes it", () => {
		const live = liveShortcuts(state({ shortcutsOpen: true }));
		expect(live.toolAdd).toBe(false);
		expect(live.toggleGrid).toBe(false);
		expect(live.help).toBe(true);
		expect(live.escape).toBe(true);
		expect(live.save).toBe(true);
	});

	it("keeps help closed while the user is typing in a dialog", () => {
		expect(liveShortcuts(state({ editDialogOpen: true })).help).toBe(false);
	});

	it("changes nothing behind a dialog or the shortcuts overlay", () => {
		for (const mode of ["railway", "timetable"] as const) {
			const keys = (overrides: Partial<ShortcutGateState>) => {
				const { undo, redo, load } = liveShortcuts(
					state({ mode, ...overrides }),
				);
				return [undo, redo, load];
			};
			expect(keys({ editDialogOpen: true })).toEqual([false, false, false]);
			expect(keys({ shortcutsOpen: true })).toEqual([false, false, true]);
		}
	});

	it("freezes the documents while asking to replace them", () => {
		const live = liveShortcuts(
			state({ canUndo: true, canRedo: true, documentsLocked: true }),
		);
		expect(live.undo).toBe(false);
		expect(live.redo).toBe(false);
		expect(live.load).toBe(false);
		expect(live.toolAdd).toBe(false);
		expect(live.modeTimetable).toBe(false);
		expect(live.help).toBe(false);
		expect(live.save).toBe(true);
	});

	it("offers the timetable list keys only while editing a timetable", () => {
		const ready = {
			timetableCanStep: true,
			timetableCanMoveUp: true,
			timetableCanMoveDown: true,
			timetableCanNextIssue: true,
		};
		const railway = liveShortcuts(state(ready));
		expect(railway.prevService).toBe(false);
		expect(railway.nextService).toBe(false);
		expect(railway.nextIssue).toBe(false);
		expect(railway.moveActionUp).toBe(false);
		expect(railway.moveActionDown).toBe(false);

		const timetable = liveShortcuts(state({ mode: "timetable", ...ready }));
		expect(timetable.prevService).toBe(true);
		expect(timetable.nextService).toBe(true);
		expect(timetable.nextIssue).toBe(true);
		expect(timetable.moveActionUp).toBe(true);
		expect(timetable.moveActionDown).toBe(true);
	});

	it("gives cut, copy, paste and move to the selected service in timetable mode", () => {
		const keys = (overrides: Partial<ShortcutGateState>) => {
			const live = liveShortcuts(state({ mode: "timetable", ...overrides }));
			return [
				live.cut,
				live.copy,
				live.paste,
				live.moveServiceUp,
				live.moveServiceDown,
			];
		};
		const ready = {
			timetableCanCopyService: true,
			timetableCanPasteService: true,
			timetableCanMoveServiceUp: true,
			timetableCanMoveServiceDown: true,
		};
		const none = [false, false, false, false, false];
		expect(keys({ areaSelected: true })).toEqual(none);
		expect(keys(ready)).toEqual([true, true, true, true, true]);
		expect(keys({ timetableCanPasteService: true })).toEqual([
			false,
			false,
			true,
			false,
			false,
		]);
		for (const blocked of [
			{ mode: "operate" },
			{ timetablePicking: true },
			{ shortcutsOpen: true },
			{ documentsLocked: true },
		] satisfies Partial<ShortcutGateState>[]) {
			expect(keys({ ...ready, ...blocked })).toEqual(none);
		}
	});

	it("follows each list key's own availability", () => {
		const live = liveShortcuts(state({ mode: "timetable" }));
		expect(live.prevService).toBe(false);
		expect(live.nextIssue).toBe(false);
		expect(live.moveActionUp).toBe(false);
		expect(live.moveActionDown).toBe(false);
	});

	it("holds the timetable list keys during a cell pick and behind the overlay", () => {
		const ready = {
			mode: "timetable" as const,
			timetableCanStep: true,
			timetableCanMoveUp: true,
			timetableCanMoveDown: true,
			timetableCanNextIssue: true,
		};
		expect(
			liveShortcuts(state({ ...ready, timetablePicking: true })).nextService,
		).toBe(false);
		expect(
			liveShortcuts(state({ ...ready, shortcutsOpen: true })).moveActionDown,
		).toBe(false);
	});
});

describe("liveShortcuts — operate mode", () => {
	const operateKeys = [
		"operateRunPause",
		"operateSlower",
		"operateFaster",
		"routeAuto",
		"routeAutoAll",
		"routePreferred",
		"routeUnrestricted",
		"routeCancel",
		"operateLog",
		"operateActionsDue",
	] as const;

	it("arms the signalling keys only in operate mode", () => {
		const operating = liveShortcuts(state({ mode: "operate" }));
		const editing = liveShortcuts(state());
		for (const id of operateKeys) {
			expect(operating[id], id).toBe(true);
			expect(editing[id], id).toBe(false);
		}
	});

	it("leaves the railway tools and undo dead while operating", () => {
		const live = liveShortcuts(state({ mode: "operate" }));
		expect(live.toolAdd).toBe(false);
		expect(live.undo).toBe(false);
	});

	it("kills the keys for the other modes while operating", () => {
		const live = liveShortcuts(state({ mode: "operate" }));
		expect(live.modeRailway).toBe(false);
		expect(live.modeTimetable).toBe(false);
		const editing = liveShortcuts(state({ mode: "timetable" }));
		expect(editing.modeRailway).toBe(true);
		expect(editing.modeOperate).toBe(true);
	});

	it("disables save and load while operating", () => {
		const operating = liveShortcuts(state({ mode: "operate" }));
		expect(operating.save).toBe(false);
		expect(operating.load).toBe(false);

		for (const mode of ["railway", "timetable"] as const) {
			const editing = liveShortcuts(state({ mode }));
			expect(editing.save, mode).toBe(true);
			expect(editing.load, mode).toBe(true);
		}
	});

	it("keeps operate keys quiet behind an overlay or open train dialog", () => {
		const live = liveShortcuts(state({ mode: "operate", shortcutsOpen: true }));
		expect(live.operateRunPause).toBe(false);
		const dialog = liveShortcuts(
			state({ mode: "operate", operateDialogOpen: true }),
		);
		expect(dialog.operateRunPause).toBe(false);
		expect(dialog.help).toBe(false);
		expect(dialog.escape).toBe(true);
	});
});
