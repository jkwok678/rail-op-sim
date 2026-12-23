import type { MapArea } from "@rail-op-sim/shared";
import { type FormEvent, useState } from "react";
import {
	NumberField,
	parsePositiveOrBlank,
} from "#/components/sim/TrackValueFields";
import { Button } from "#/components/ui/button";
import { placement } from "#/editor/placement";
import { useChanged } from "#/hooks/useChanged";
import { connectionProblem } from "#/lib/connectionProblem";
import { useEditorStore } from "#/store/editor-store";

const TITLE = "Speed and length for each track";
const BLANK = { speed: "", length: "", refused: false };

function ValuesForm({ area }: { area: MapArea }) {
	const [draft, setDraft] = useState(BLANK);
	// why: numbers typed for one area must not be applied to the next.
	if (useChanged(area)) setDraft(BLANK);

	const handleApply = (e: FormEvent) => {
		e.preventDefault();
		const speed = parsePositiveOrBlank(draft.speed);
		const length = parsePositiveOrBlank(draft.length);
		if (speed === undefined || length === undefined) {
			setDraft((prev) => ({ ...prev, refused: true }));
			return;
		}
		placement.current?.applyAreaValues({ speed, length });
		setDraft(BLANK);
	};

	return (
		<form aria-label={TITLE} noValidate onSubmit={handleApply}>
			<div className="font-medium mb-2">{TITLE}</div>
			<div className="grid grid-cols-2 gap-x-2">
				<div>
					<NumberField
						id="area-speed"
						label="Speed (km/h)"
						value={draft.speed}
						blankMeans="No change"
						showInvalid={draft.refused}
						onChange={(speed) => setDraft((prev) => ({ ...prev, speed }))}
					/>
				</div>
				<div>
					<NumberField
						id="area-length"
						label="Length per track (m)"
						value={draft.length}
						blankMeans="No change"
						showInvalid={draft.refused}
						onChange={(length) => setDraft((prev) => ({ ...prev, length }))}
					/>
				</div>
			</div>
			{draft.refused && (
				<div role="alert" className="mb-2 text-destructive">
					Speed and length must be more than 0, or blank for no change.
				</div>
			)}
			<Button type="submit" variant="default" size="xs">
				Apply
			</Button>
		</form>
	);
}

function BothDirectionsButton() {
	const problem = useEditorStore((s) => connectionProblem(s.trackStatus));
	return (
		<>
			<Button
				variant="outline"
				size="xs"
				disabled={problem !== null}
				aria-describedby={problem ? "both-directions-problem" : undefined}
				onClick={() => placement.current?.allowBothDirections()}
			>
				Allow both directions
			</Button>
			{problem && (
				<p id="both-directions-problem" className="mt-1 text-muted-foreground">
					{`Not yet: ${problem}`}
				</p>
			)}
		</>
	);
}

export function AreaTrackForm({ area }: { area: MapArea }) {
	return (
		<>
			<div className="mt-3 border-t border-border pt-3">
				<ValuesForm area={area} />
			</div>
			<div className="mt-3 border-t border-border pt-3">
				<BothDirectionsButton />
			</div>
		</>
	);
}
