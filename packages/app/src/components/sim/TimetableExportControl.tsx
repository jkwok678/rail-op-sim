import { ListBullets } from "@phosphor-icons/react";
import { Button } from "#/components/ui/button";
import { exportTimetableTextList } from "#/lib/timetableExport";
import { unusableTimetableReason, useModeStore } from "#/store/mode-store";
import { useTimetableStore } from "#/store/timetable-store";

const LABEL = "Export as a text list (.txt)";

export function TimetableExportControl() {
	const mode = useModeStore((s) => s.mode);
	const reason = useTimetableStore((s) =>
		unusableTimetableReason(s.timetable, s.issues),
	);
	if (mode !== "timetable") return null;
	return (
		<Button
			variant="ghost"
			size="icon-xs"
			// why: a disabled button takes no pointer, so its title would never show the reason.
			aria-disabled={reason !== null}
			className="aria-disabled:opacity-50"
			onClick={reason === null ? exportTimetableTextList : undefined}
			aria-label={LABEL}
			title={reason ? `${LABEL}. ${reason}.` : `${LABEL}, in time order.`}
		>
			<ListBullets />
		</Button>
	);
}
