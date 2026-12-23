import type { Lesson } from "#/lib/lesson";
import {
	NOTHING_DONE,
	noteProgress,
	TUTORIAL_STEPS,
	tutorialCard,
} from "#/lib/tutorial";
import { useOperateStore } from "#/store/operate-store";
import { restartSimSession } from "#/store/sim-bridge";
import { useWelcomeStore } from "#/store/welcome-store";

function chooseRailway(): void {
	const { show, setStep } = useWelcomeStore.getState();
	show();
	setStep("operate");
}

export const operateLesson: Lesson = {
	steps: TUTORIAL_STEPS,
	modes: ["operate"],
	finish: { label: "Choose a railway", run: chooseRailway },
	restart: restartSimSession,
	watch(report) {
		let progress = NOTHING_DONE;
		const update = () => {
			const session = useOperateStore.getState();
			const card = tutorialCard(progress, session);
			const started = session.view !== null && session.view.run !== "prestart";
			report({ ...card, canRestart: started || card.stuck });
		};
		const stop = useOperateStore.subscribe(({ view }, { view: before }) => {
			if (view !== before) progress = noteProgress(progress, before, view);
			update();
		});
		update();
		return {
			next: () => {
				progress = { ...progress, introRead: true };
				update();
			},
			stop,
		};
	},
};
