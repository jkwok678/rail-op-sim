import { Button } from "#/components/ui/button";
import type { Lesson, LessonCard } from "#/lib/lesson";
import {
	endTutorial,
	finishLesson,
	nextStep,
	useTutorialStore,
} from "#/store/tutorial-store";

/**
 * why: the status region stays mounted with nothing in it, because a screen
 * reader announces what changes inside one, not one that appears already full.
 * The card sits beside the pan buttons, clear of a side panel laid over the map.
 */
export function TutorialCard() {
	const lesson = useTutorialStore((s) => s.lesson);
	const card = useTutorialStore((s) => s.card);
	const running = lesson && card;
	return (
		<section
			aria-label={running ? "Tutorial" : undefined}
			className={
				running
					? "absolute bottom-4 left-36 z-10 grid w-64 max-w-[calc(100%-10rem)] gap-2 rounded-xl border border-primary/40 bg-background/95 p-3 text-xs shadow-sm backdrop-blur-sm lg:w-80"
					: "sr-only"
			}
		>
			<div role="status" aria-label="Tutorial step" className="grid gap-1">
				{running ? (
					<>
						<p className="text-[10px] text-muted-foreground">
							Step {card.step} of {lesson.steps}
						</p>
						<p className="text-sm font-medium">{card.title}</p>
						<p>{card.text}</p>
					</>
				) : null}
			</div>
			{running ? <CardButtons lesson={lesson} card={card} /> : null}
		</section>
	);
}

function CardButtons({ lesson, card }: { lesson: Lesson; card: LessonCard }) {
	const { step, stuck, canRestart } = card;
	return (
		<div className="flex flex-wrap gap-1">
			{step === 1 && !stuck ? (
				<Button size="xs" onClick={nextStep}>
					Next
				</Button>
			) : null}
			{step === lesson.steps && !stuck ? (
				<Button size="xs" onClick={finishLesson}>
					{lesson.finish.label}
				</Button>
			) : null}
			{canRestart ? (
				<Button
					variant={stuck ? "default" : "outline"}
					size="xs"
					onClick={lesson.restart}
				>
					Start again
				</Button>
			) : null}
			<Button variant="ghost" size="xs" onClick={endTutorial}>
				End tutorial
			</Button>
		</div>
	);
}
