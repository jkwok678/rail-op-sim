import { ArrowSquareOut } from "@phosphor-icons/react";
import { Button } from "#/components/ui/button";
import { exportRailosTimetable } from "#/lib/railosExport";
import { useModeStore } from "#/store/mode-store";

const LABEL = "Export for RailOS (.ttb)";

/** why: we write no .rly, so the title says which railway the track positions fit before the file is made. */
export function RailosExportControl() {
	const mode = useModeStore((s) => s.mode);
	if (mode !== "timetable") return null;
	return (
		<Button
			variant="ghost"
			size="icon-xs"
			onClick={exportRailosTimetable}
			aria-label={LABEL}
			title={`${LABEL}. Track positions only match the original RailOS railway (.rly).`}
		>
			<ArrowSquareOut />
		</Button>
	);
}
