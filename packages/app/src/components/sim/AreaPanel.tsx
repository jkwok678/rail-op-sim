import {
	isInArea,
	type MapArea,
	SignalAspect,
	type SignalAspectValue,
} from "@rail-op-sim/shared";
import { useState } from "react";
import { Button } from "#/components/ui/button";
import { KbdGroup } from "#/components/ui/kbd";
import { placement } from "#/editor/placement";
import { plural } from "#/lib/plural";
import { shortcutKeys } from "#/lib/shortcuts";
import { type AddKind, useEditorStore } from "#/store/editor-store";
import { PieceList } from "./PieceList";

function countTrackIn(area: MapArea): number {
	let count = 0;
	placement.current?.map.forEachTrack((track) => {
		if (isInArea(area, track.getLocationX(), track.getLocationY())) count++;
	});
	return count;
}

function FillList({ onClose }: { onClose: () => void }) {
	const [kind, setKind] = useState<AddKind | null>(null);
	const [aspect, setAspect] = useState<SignalAspectValue>(
		SignalAspect.FOUR_ASPECT,
	);
	const [nothingPlaced, setNothingPlaced] = useState(false);

	const fill = (chosen: AddKind, subtype: string) => {
		const placed = placement.current?.fillSelection({
			kind: chosen,
			subtype,
			aspect,
		});
		setNothingPlaced(!placed);
	};

	return (
		<div className="mt-3 border-t border-border pt-3">
			{nothingPlaced && (
				<div role="alert" className="mb-2 text-destructive">
					There is no room for that piece in this area.
				</div>
			)}
			<div className="max-h-[50vh] overflow-y-auto">
				<PieceList
					title="Fill with"
					kind={kind}
					selectedSubtype={null}
					aspect={aspect}
					without="levelCrossing"
					onKindChange={setKind}
					onPieceChosen={fill}
					onAspectChange={setAspect}
					onClose={onClose}
				/>
			</div>
		</div>
	);
}

export function AreaPanel() {
	const area = useEditorStore((s) => s.selectedArea);
	// why: React cannot see the map change, but every change to it reaches the store, which runs this selector again.
	const trackCount = useEditorStore((s) =>
		s.selectedArea ? countTrackIn(s.selectedArea) : 0,
	);
	const [areaToFill, setAreaToFill] = useState<MapArea | null>(null);
	if (!area) return null;
	// why: compared with the area it was opened for, so drawing another area closes the list.
	const filling = areaToFill === area;

	return (
		<section
			aria-label="Selected area"
			// why: the panel opens while the area is still being dragged, and must not take the pointer from the map.
			className="absolute right-4 top-16 z-10 w-80 rounded-none border border-border bg-background/95 p-3 shadow-sm backdrop-blur-sm text-xs [body:has(canvas:active)_&]:pointer-events-none"
		>
			<div className="font-medium mb-2">Selected area</div>
			<div className="text-muted-foreground mb-2 space-y-0.5">
				<div>
					{`${area.right - area.left + 1} × ${area.top - area.bottom + 1} cells`}
				</div>
				<div>{plural(trackCount, "track piece")}</div>
			</div>
			<div className="flex flex-wrap gap-1.5 mt-3">
				<Button
					variant="outline"
					size="xs"
					aria-expanded={filling}
					onClick={() => setAreaToFill(filling ? null : area)}
				>
					Fill
				</Button>
				<Button
					variant="destructive"
					size="xs"
					onClick={() => placement.current?.deleteSelection()}
				>
					Delete
					<KbdGroup className="ml-1" keys={shortcutKeys("deleteElement")} />
				</Button>
			</div>
			{filling && <FillList onClose={() => setAreaToFill(null)} />}
		</section>
	);
}
