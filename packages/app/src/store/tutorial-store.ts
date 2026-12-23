import { create } from "zustand";
import {
	NOTHING_DONE,
	noteProgress,
	type TutorialProgress,
} from "#/lib/tutorial";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";

/** why: kept in memory only, so a reload resumes the session as normal without the tutorial. */
export interface TutorialState {
	/** why: null while no tutorial is running. */
	progress: TutorialProgress | null;
}

export const useTutorialStore = create<TutorialState>(() => ({
	progress: null,
}));

let stopWatching: () => void = () => {};

export function endTutorial(): void {
	stopWatching();
	stopWatching = () => {};
	useTutorialStore.setState({ progress: null });
}

/** why: opening other work also leaves operate mode first, so that one change ends the tutorial for both. */
export function beginTutorial(): void {
	endTutorial();
	useTutorialStore.setState({ progress: NOTHING_DONE });
	const stops = [
		useOperateStore.subscribe(({ view }, { view: before }) => {
			if (view === before) return;
			useTutorialStore.setState(({ progress }) => ({
				progress: progress && noteProgress(progress, before, view),
			}));
		}),
		useModeStore.subscribe(({ mode }) => {
			if (mode !== "operate") endTutorial();
		}),
	];
	stopWatching = () => {
		for (const stop of stops) stop();
	};
}

export function finishIntro(): void {
	useTutorialStore.setState(({ progress }) => ({
		progress: progress && { ...progress, introRead: true },
	}));
}
