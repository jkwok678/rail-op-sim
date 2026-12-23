import { useShallow } from "zustand/react/shallow";
import { Button } from "#/components/ui/button";
import { NOTHING_DONE, TUTORIAL_STEPS, tutorialCard } from "#/lib/tutorial";
import { chooseRailway } from "#/lib/tutorialActions";
import { useOperateStore } from "#/store/operate-store";
import { restartSimSession } from "#/store/sim-bridge";
import {
	endTutorial,
	finishIntro,
	useTutorialStore,
} from "#/store/tutorial-store";

/**
 * why: the status region stays mounted with nothing in it, because a screen
 * reader announces what changes inside one, not one that appears already full.
 * The card sits beside the pan buttons, clear of a side panel laid over the map.
 */
export function TutorialCard() {
	const progress = useTutorialStore(useShallow((s) => s.progress));
	const { step, title, text, stuck } = useOperateStore(
		useShallow((s) => tutorialCard(progress ?? NOTHING_DONE, s)),
	);
	return (
		<section
			aria-label={progress ? "Tutorial" : undefined}
			className={
				progress
					? "absolute bottom-4 left-36 z-10 grid w-64 max-w-[calc(100%-10rem)] gap-2 rounded-xl border border-primary/40 bg-background/95 p-3 text-xs shadow-sm backdrop-blur-sm lg:w-80"
					: "sr-only"
			}
		>
			<div role="status" aria-label="Tutorial step" className="grid gap-1">
				{progress ? (
					<>
						<p className="text-[10px] text-muted-foreground">
							Step {step} of {TUTORIAL_STEPS}
						</p>
						<p className="text-sm font-medium">{title}</p>
						<p>{text}</p>
					</>
				) : null}
			</div>
			{progress ? <CardButtons step={step} stuck={stuck} /> : null}
		</section>
	);
}

function CardButtons({ step, stuck }: { step: number; stuck: boolean }) {
	const started = useOperateStore(
		({ view }) => view !== null && view.run !== "prestart",
	);
	return (
		<div className="flex flex-wrap gap-1">
			{step === 1 && !stuck ? (
				<Button size="xs" onClick={finishIntro}>
					Next
				</Button>
			) : null}
			{step === TUTORIAL_STEPS && !stuck ? (
				<Button size="xs" onClick={chooseRailway}>
					Choose a railway
				</Button>
			) : null}
			{started || stuck ? (
				<Button
					variant={stuck ? "default" : "outline"}
					size="xs"
					onClick={restartSimSession}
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
