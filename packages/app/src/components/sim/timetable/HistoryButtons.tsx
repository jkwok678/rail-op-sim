import { ArrowUUpLeft, ArrowUUpRight } from "@phosphor-icons/react";
import { Button } from "#/components/ui/button";
import { placement } from "#/editor/placement";
import { useShortcutDisplay } from "#/hooks/useShortcutDisplay";
import { useTimetableStore } from "#/store/timetable-store";

export function HistoryButtons() {
	const canUndo = useTimetableStore((s) => s.history.past.length > 0);
	const canRedo = useTimetableStore((s) => s.history.future.length > 0);
	const undo = useTimetableStore((s) => s.undo);
	const redo = useTimetableStore((s) => s.redo);
	const undoKey = useShortcutDisplay("undo");
	const redoKey = useShortcutDisplay("redo");
	const map = placement.current?.map ?? null;

	return (
		<div className="flex">
			<Button
				variant="ghost"
				size="icon-sm"
				aria-label="Undo"
				title={`Undo (${undoKey})`}
				disabled={!canUndo}
				onClick={() => undo(map)}
			>
				<ArrowUUpLeft />
			</Button>
			<Button
				variant="ghost"
				size="icon-sm"
				aria-label="Redo"
				title={`Redo (${redoKey})`}
				disabled={!canRedo}
				onClick={() => redo(map)}
			>
				<ArrowUUpRight />
			</Button>
		</div>
	);
}
