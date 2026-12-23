import { Button } from "#/components/ui/button";
import type { Lesson, LessonCard } from "#/lib/lesson";
import { cn } from "#/lib/utils";
import { useModeStore } from "#/store/mode-store";
import {
	endTutorial,
	finishLesson,
	nextStep,
	useTutorialStore,
} from "#/store/tutorial-store";

/**
 * why: the status region stays mounted with nothing in it, because a screen
 * reader announces what changes inside one, not one that appears already full.
 * The card sits beside the pan buttons, clear of a side panel laid over the
 * map; in timetable mode below 1024px the 34rem panel leaves only a narrow
 * strip on the left, so the card moves to the top-left of that strip. Below
 * 784px the strip is narrower than the card, so it lies over the empty part of
 * the service list instead of over the fields, and above the pan buttons.
 */
export function TutorialCard() {
	const lesson = useTutorialStore((s) => s.lesson);
	const card = useTutorialStore((s) => s.card);
	const timetableMode = useModeStore((s) => s.mode === "timetable");
	const running = lesson && card;
	return (
		<section
			aria-label={running ? "Tutorial" : undefined}
			className={
				running
					? cn(
							"absolute bottom-4 left-36 z-10 grid w-64 max-w-[calc(100%-10rem)] gap-2 rounded-xl border border-primary/40 bg-background/95 p-3 text-xs shadow-sm backdrop-blur-sm lg:w-80",
							timetableMode &&
								"max-lg:bottom-auto max-lg:top-16 max-lg:left-4 max-lg:w-56 max-lg:max-w-[calc(100%-2rem)] max-[49rem]:top-auto max-[49rem]:bottom-28 max-[49rem]:left-2 max-[49rem]:w-44",
						)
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
	const { step, stuck, canNext, canRestart } = card;
	return (
		<div className="flex flex-wrap gap-1">
			{canNext && !stuck ? (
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
