import { create } from "zustand";

/** why: each entry describes what is about to be lost, or is null when there is nothing of that kind to lose. */
export interface WorkAtStake {
	railway: string | null;
	timetable: string | null;
	session: string | null;
}

export interface ReplacePrompt {
	title: string;
	confirm: string;
	/** why: takes the place of the warning that undo cannot bring the work back, for a change that it can. */
	description?: string;
	atStake: WorkAtStake;
}

/** why: a dialog that is already open asks inside itself; anything else gets a dialog of its own. */
export type PromptHost = "dialog" | "welcome" | "railosImport" | "saves";

export interface ReplacePromptState {
	open: boolean;
	host: PromptHost;
	/** why: kept after an answer, so the dialog still has its text while it animates out. */
	prompt: ReplacePrompt | null;
	settle: ((confirmed: boolean) => void) | null;
	ask: (prompt: ReplacePrompt, host: PromptHost) => Promise<boolean>;
	answer: (confirmed: boolean) => void;
}

export const useReplacePromptStore = create<ReplacePromptState>((set, get) => ({
	open: false,
	host: "dialog",
	prompt: null,
	settle: null,
	ask: (prompt, host) => {
		// why: a second question would otherwise leave the first caller waiting forever.
		get().answer(false);
		return new Promise((resolve) => {
			set({ open: true, host, prompt, settle: resolve });
		});
	},
	answer: (confirmed) => {
		const { settle } = get();
		set({ open: false, settle: null });
		settle?.(confirmed);
	},
}));
