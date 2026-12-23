import { create } from "zustand";
import type { RestoredSession } from "#/lib/sessionActions";

/**
 * why: the welcome dialog opens on every load, before the canvas exists, so
 * its choices wait for `booted`. The autosave is read by then, and what it
 * held is offered as `resume` until the user picks something.
 */

export type WelcomeStep = "home" | "timetable" | "operate" | "tutorials";

export interface WelcomeState {
	open: boolean;
	step: WelcomeStep;
	booted: boolean;
	resume: RestoredSession | null;
	setBooted: (resume: RestoredSession | null) => void;
	show: () => void;
	close: () => void;
	setStep: (step: WelcomeStep) => void;
}

export const useWelcomeStore = create<WelcomeState>((set) => ({
	open: true,
	step: "home",
	booted: false,
	resume: null,
	setBooted: (resume) => set({ booted: true, resume }),
	show: () => set({ open: true, step: "home" }),
	/** why: once anything is chosen the autosave no longer describes the session, so it is not offered again. */
	close: () => set({ open: false, step: "home", resume: null }),
	setStep: (step) => set({ step }),
}));
