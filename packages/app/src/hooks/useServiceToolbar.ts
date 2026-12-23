import { moveActionTo } from "#/lib/timetableNav";
import { useTimetableStore } from "#/store/timetable-store";

/** why: the buttons and the keys both read this, so a key cannot do what its button refuses. */
export function useServiceToolbar() {
	const services = useTimetableStore((s) => s.timetable.services);
	const selectedRef = useTimetableStore((s) => s.selectedServiceRef);
	const canPaste = useTimetableStore((s) => s.copiedService !== null);
	const sorted = useTimetableStore((s) => s.serviceOrder !== "timetable");
	const found = services.findIndex((service) => service.ref === selectedRef);
	const at = found < 0 ? null : found;
	const canMove = (direction: -1 | 1): boolean =>
		!sorted && moveActionTo(services.length, at, direction) !== null;
	return {
		sorted,
		canCopy: at !== null,
		canPaste,
		canMoveUp: canMove(-1),
		canMoveDown: canMove(1),
	};
}
