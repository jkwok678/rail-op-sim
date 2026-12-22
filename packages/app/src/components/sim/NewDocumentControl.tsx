import { FilePlus } from "@phosphor-icons/react";
import { Button } from "#/components/ui/button";
import { clearTimetable, newRailway } from "#/lib/documentActions";
import { useModeStore } from "#/store/mode-store";

const ACTIONS = {
	railway: { label: "New railway", run: newRailway },
	timetable: { label: "Clear timetable", run: clearTimetable },
} as const;

/** why: autosave restores the session on refresh, so this is the way back to an empty canvas. */
export function NewDocumentControl() {
	const mode = useModeStore((s) => s.mode);
	if (mode === "operate") return null;
	const { label, run } = ACTIONS[mode];

	return (
		<Button
			variant="ghost"
			size="icon-xs"
			onClick={() => void run()}
			aria-label={label}
			title={label}
		>
			<FilePlus />
		</Button>
	);
}
