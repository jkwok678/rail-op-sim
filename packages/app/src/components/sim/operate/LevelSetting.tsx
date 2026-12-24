import { DISRUPTION_LEVELS, type DisruptionLevel } from "@rail-op-sim/shared";
import { Button } from "#/components/ui/button";
import { useOperateStore } from "#/store/operate-store";

const LEVEL_LABELS: Record<DisruptionLevel, string> = {
	none: "None",
	minor: "Minor",
	moderate: "Moderate",
	major: "Major",
};

export function LevelSetting({
	label,
	setting,
	onChange,
}: {
	label: string;
	setting: "delays" | "failures";
	onChange: (level: DisruptionLevel) => void;
}) {
	const current = useOperateStore((s) => s.view?.disruptions[setting]);
	const live = useOperateStore((s) => s.view !== null && s.status !== "error");
	return (
		<div
			role="radiogroup"
			aria-label={label}
			className="flex flex-wrap items-center gap-1"
		>
			<span className="w-full text-muted-foreground">{label}</span>
			{DISRUPTION_LEVELS.map((level) => (
				<Button
					key={level}
					role="radio"
					aria-checked={level === current}
					variant={level === current ? "secondary" : "ghost"}
					size="xs"
					disabled={!live}
					onClick={() => onChange(level)}
				>
					{LEVEL_LABELS[level]}
				</Button>
			))}
		</div>
	);
}
