import { entriesOf } from "@rail-op-sim/shared";
import { useMemo } from "react";
import { moveActionTo } from "#/lib/timetableNav";
import { isSelected } from "#/lib/timetableSelection";
import { useTimetableStore } from "#/store/timetable-store";

/** why: the buttons and the keys both read this, so a key cannot do what its button refuses. */
export function useServiceToolbar() {
	const timetable = useTimetableStore((s) => s.timetable);
	const selectedServiceRef = useTimetableStore((s) => s.selectedServiceRef);
	const selectedCommentIndex = useTimetableStore((s) => s.selectedCommentIndex);
	const canPaste = useTimetableStore((s) => s.copiedEntry !== null);
	const sorted = useTimetableStore((s) => s.serviceOrder !== "timetable");
	const entries = useMemo(() => entriesOf(timetable), [timetable]);
	const found = entries.findIndex((entry) =>
		isSelected(entry, { selectedServiceRef, selectedCommentIndex }),
	);
	const at = found < 0 ? null : found;
	const canMove = (direction: -1 | 1): boolean =>
		!sorted && moveActionTo(entries.length, at, direction) !== null;
	return {
		sorted,
		canCopy: at !== null,
		canPaste,
		canMoveUp: canMove(-1),
		canMoveDown: canMove(1),
	};
}
