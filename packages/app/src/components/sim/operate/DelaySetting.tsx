import { DISRUPTION_LEVELS, type DisruptionLevel } from "@rail-op-sim/shared";
import { Button } from "#/components/ui/button";
import { setDelayMode } from "#/lib/operateActions";
import { useOperateStore } from "#/store/operate-store";

const LEVEL_LABELS: Record<DisruptionLevel, string> = {
	none: "None",
	minor: "Minor",
	moderate: "Moderate",
	major: "Major",
};

export function DelaySetting() {
	const mode = useOperateStore((s) => s.view?.disruptions.delays);
	const live = useOperateStore((s) => s.view !== null && s.status !== "error");
	return (
		<div
			role="radiogroup"
			aria-label="Random delays"
			className="flex flex-wrap items-center gap-1"
		>
			<span className="w-full text-muted-foreground">Random delays</span>
			{DISRUPTION_LEVELS.map((level) => (
				<Button
					key={level}
					role="radio"
					aria-checked={level === mode}
					variant={level === mode ? "secondary" : "ghost"}
					size="xs"
					disabled={!live}
					onClick={() => setDelayMode(level)}
				>
					{LEVEL_LABELS[level]}
				</Button>
			))}
		</div>
	);
}
