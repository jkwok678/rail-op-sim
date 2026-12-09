import { create } from "zustand";

/** why: the welcome dialog closes as soon as a RailOS file is applied, so what the converter skipped needs a surface that outlives it. */
export interface ImportNoticeState {
	fileNames: string[];
	warnings: string[];
	show: (fileNames: string[], warnings: string[]) => void;
	dismiss: () => void;
}

export const useImportNoticeStore = create<ImportNoticeState>((set) => ({
	fileNames: [],
	warnings: [],
	show: (fileNames, warnings) => set({ fileNames, warnings }),
	dismiss: () => set({ fileNames: [], warnings: [] }),
}));
