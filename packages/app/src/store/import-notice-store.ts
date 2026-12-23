import { create } from "zustand";

/** why: the welcome dialog closes as soon as a RailOS file is applied, so what the converter skipped needs a surface that outlives it. An export reports here too, because a download has no screen of its own. */
export interface ImportNoticeState {
	fileNames: string[];
	warnings: string[];
	exported: boolean;
	show: (fileNames: string[], warnings: string[]) => void;
	showExport: (fileName: string, warnings: string[]) => void;
	dismiss: () => void;
}

export const useImportNoticeStore = create<ImportNoticeState>((set) => ({
	fileNames: [],
	warnings: [],
	exported: false,
	show: (fileNames, warnings) => set({ fileNames, warnings, exported: false }),
	showExport: (fileName, warnings) =>
		set({ fileNames: [fileName], warnings, exported: true }),
	dismiss: () => set({ fileNames: [], warnings: [] }),
}));
