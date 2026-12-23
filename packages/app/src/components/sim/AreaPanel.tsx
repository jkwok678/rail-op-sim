import { isInArea, type MapArea } from "@rail-op-sim/shared";
import { Button } from "#/components/ui/button";
import { KbdGroup } from "#/components/ui/kbd";
import { placement } from "#/editor/placement";
import { plural } from "#/lib/plural";
import { shortcutKeys } from "#/lib/shortcuts";
import { useEditorStore } from "#/store/editor-store";

function countTrackIn(area: MapArea): number {
	let count = 0;
	placement.current?.map.forEachTrack((track) => {
		if (isInArea(area, track.getLocationX(), track.getLocationY())) count++;
	});
	return count;
}

export function AreaPanel() {
	const area = useEditorStore((s) => s.selectedArea);
	// why: React cannot see the map change, but every change to it reaches the store, which runs this selector again.
	const trackCount = useEditorStore((s) =>
		s.selectedArea ? countTrackIn(s.selectedArea) : 0,
	);
	if (!area) return null;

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
					variant="destructive"
					size="xs"
					onClick={() => placement.current?.deleteSelection()}
				>
					Delete
					<KbdGroup className="ml-1" keys={shortcutKeys("deleteElement")} />
				</Button>
			</div>
		</section>
	);
}
