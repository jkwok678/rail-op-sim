import { create } from "zustand";
import type { SaveRecord } from "#/lib/db";

/** why: a step that needs a second answer names the save it is about, so only that row asks. */
export interface SaveStep {
	kind: "replace" | "rename" | "delete";
	id: string;
	/** why: for a replace this is the name as typed, so the answer is about the same name as the question. */
	name: string;
}

export interface SavesState {
	open: boolean;
	/** why: null until the list has been read, which is not the same as having no saves. */
	saves: SaveRecord[] | null;
	busy: boolean;
	problem: string | null;
	/** why: a finished save changes little on screen, so it is said as well. */
	notice: string | null;
	step: SaveStep | null;
	/** why: the save whose session cannot be resumed. Opening it again accepts that. */
	sessionLostIn: string | null;
	setStep: (step: SaveStep | null) => void;
	close: () => void;
}

export const useSavesStore = create<SavesState>((set) => ({
	open: false,
	saves: null,
	busy: false,
	problem: null,
	notice: null,
	step: null,
	sessionLostIn: null,
	setStep: (step) => set({ step, problem: null, notice: null }),
	close: () => set({ open: false, step: null }),
}));
