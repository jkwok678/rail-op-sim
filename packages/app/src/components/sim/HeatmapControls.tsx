import { Button } from "#/components/ui/button";
import { cssHex } from "#/lib/cssHex";
import type { HeatmapKind } from "#/lib/displaySettings";
import { heatmapKey } from "#/renderer/heatmap";
import { useEditorStore } from "#/store/editor-store";

const HEATMAPS: { kind: HeatmapKind; label: string; unit: string }[] = [
	{ kind: "speed", label: "Speed", unit: "km/h" },
	{ kind: "length", label: "Length", unit: "m" },
];

const percent = (position: number): string => `${position * 100}%`;

function HeatmapKey({ kind, unit }: { kind: HeatmapKind; unit: string }) {
	const redHigh = useEditorStore((s) => s.heatmapRedHigh);
	const stops = heatmapKey(kind, redHigh);
	const gradient = stops
		.map(({ color, position }) => `${cssHex(color)} ${percent(position)}`)
		.join(", ");
	return (
		<figure className="mx-3 mt-2" aria-label={`Heatmap key, in ${unit}`}>
			<div
				className="h-2.5 ring-1 ring-border"
				style={{ backgroundImage: `linear-gradient(to right, ${gradient})` }}
			/>
			<div className="relative mt-1 h-3 text-[10px] text-muted-foreground tabular-nums">
				{stops.map(({ value, position }) => (
					<span
						key={value}
						className="absolute -translate-x-1/2"
						style={{ left: percent(position) }}
					>
						{value}
					</span>
				))}
			</div>
			<figcaption className="text-center text-[10px] text-muted-foreground">
				{unit}
			</figcaption>
		</figure>
	);
}

export function HeatmapControls() {
	const heatmap = useEditorStore((s) => s.heatmap);
	const toggleHeatmap = useEditorStore((s) => s.toggleHeatmap);
	const shown = HEATMAPS.find(({ kind }) => kind === heatmap);

	return (
		<>
			<fieldset
				className="m-0 flex items-center gap-1.5 border-0 p-0"
				aria-label="Heatmap"
			>
				<span className="mr-auto font-medium">Heatmap</span>
				{HEATMAPS.map(({ kind, label }) => (
					<Button
						key={kind}
						variant={kind === heatmap ? "default" : "outline"}
						size="xs"
						aria-pressed={kind === heatmap}
						onClick={() => toggleHeatmap(kind)}
					>
						{label}
					</Button>
				))}
			</fieldset>
			{shown ? <HeatmapKey {...shown} /> : null}
		</>
	);
}
