import {
	aspectToLabel,
	SignalAspect,
	type SignalAspectValue,
} from "@rail-op-sim/shared";
import { Button } from "#/components/ui/button";
import { ASPECT_SVG_MAP } from "#/lib/svgMap";
import { AspectPreview } from "./AspectPreview";

const ASPECT_OPTIONS: {
	value: SignalAspectValue;
	label: string;
	filename: string;
}[] = [
	{
		value: SignalAspect.FOUR_ASPECT,
		label: aspectToLabel(SignalAspect.FOUR_ASPECT),
		filename: ASPECT_SVG_MAP[SignalAspect.FOUR_ASPECT],
	},
	{
		value: SignalAspect.THREE_ASPECT,
		label: aspectToLabel(SignalAspect.THREE_ASPECT),
		filename: ASPECT_SVG_MAP[SignalAspect.THREE_ASPECT],
	},
	{
		value: SignalAspect.TWO_ASPECT,
		label: aspectToLabel(SignalAspect.TWO_ASPECT),
		filename: ASPECT_SVG_MAP[SignalAspect.TWO_ASPECT],
	},
	{
		value: SignalAspect.SHUNT,
		label: aspectToLabel(SignalAspect.SHUNT),
		filename: ASPECT_SVG_MAP[SignalAspect.SHUNT],
	},
];

export function AspectPicker({
	value: selected,
	onChange,
}: {
	value: number | null;
	onChange: (aspect: SignalAspectValue) => void;
}) {
	return (
		<fieldset>
			<legend className="mb-1.5 text-xs font-medium text-muted-foreground">
				Signal type
			</legend>
			<div className="flex flex-wrap gap-1">
				{ASPECT_OPTIONS.map(({ value, label, filename }) => (
					<Button
						key={value}
						type="button"
						variant={selected === value ? "secondary" : "ghost"}
						size="icon-lg"
						aria-label={label}
						aria-pressed={selected === value}
						onClick={() => onChange(value)}
					>
						<AspectPreview filename={filename} />
					</Button>
				))}
			</div>
		</fieldset>
	);
}
