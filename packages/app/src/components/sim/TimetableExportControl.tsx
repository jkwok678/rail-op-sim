import { ListBullets, Table } from "@phosphor-icons/react";
import { Button } from "#/components/ui/button";
import {
	exportTimetableSpreadsheet,
	exportTimetableTextList,
} from "#/lib/timetableExport";
import { unusableTimetableReason, useModeStore } from "#/store/mode-store";
import { useTimetableStore } from "#/store/timetable-store";

const EXPORTS = [
	{
		label: "Export as a text list (.txt)",
		detail: "in time order",
		Icon: ListBullets,
		run: exportTimetableTextList,
	},
	{
		label: "Export as a spreadsheet (.csv)",
		detail: "with a column for each train",
		Icon: Table,
		run: exportTimetableSpreadsheet,
	},
];

export function TimetableExportControl() {
	const mode = useModeStore((s) => s.mode);
	const reason = useTimetableStore((s) =>
		unusableTimetableReason(s.timetable, s.issues),
	);
	if (mode !== "timetable") return null;
	return EXPORTS.map(({ label, detail, Icon, run }) => (
		<Button
			key={label}
			variant="ghost"
			size="icon-xs"
			// why: a disabled button takes no pointer, so its title would never show the reason.
			aria-disabled={reason !== null}
			className="aria-disabled:opacity-50"
			onClick={reason === null ? run : undefined}
			aria-label={label}
			title={reason ? `${label}. ${reason}.` : `${label}, ${detail}.`}
		>
			<Icon />
		</Button>
	));
}
