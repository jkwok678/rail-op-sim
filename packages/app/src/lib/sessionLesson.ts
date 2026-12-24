import type { SimView } from "@rail-op-sim/shared";
import type { Lesson, LessonCard } from "#/lib/lesson";
import { type OperateState, useOperateStore } from "#/store/operate-store";
import { restartSimSession } from "#/store/sim-bridge";

/** why: these lessons only watch the running session, so they differ in what they note and say, not in how they watch. */
export interface SessionLesson<P extends { introRead: boolean }> {
	steps: number;
	finish: Lesson["finish"];
	nothingDone: P;
	note: (progress: P, before: SimView | null, after: SimView | null) => P;
	card: (
		progress: P,
		session: OperateState,
	) => Omit<LessonCard, "canNext" | "canRestart">;
}

export function sessionLesson<P extends { introRead: boolean }>({
	steps,
	finish,
	nothingDone,
	note,
	card: cardFor,
}: SessionLesson<P>): Lesson {
	return {
		steps,
		modes: ["operate"],
		finish,
		restart: restartSimSession,
		watch(report) {
			let progress = nothingDone;
			const update = () => {
				const session = useOperateStore.getState();
				const card = cardFor(progress, session);
				const started =
					session.view !== null && session.view.run !== "prestart";
				report({
					...card,
					canNext: card.step === 1 && !card.stuck,
					canRestart: started || card.stuck,
				});
			};
			const stop = useOperateStore.subscribe(({ view }, { view: before }) => {
				if (view !== before) progress = note(progress, before, view);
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
}
