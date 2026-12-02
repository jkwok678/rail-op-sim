import { Button } from "#/components/ui/button";
import {
	type AppMode,
	useBlockedReasons,
	useModeStore,
} from "#/store/mode-store";

const MODE_LABEL: Record<AppMode, string> = {
	railway: "Railway",
	timetable: "Timetable",
	operate: "Operate",
};

/** why: a refused mode switch has no other surface, and reading the reason live clears the notice once the cause is fixed. */
export function ModeGateNotice() {
	const notice = useModeStore((s) => s.blockedNotice);
	const dismiss = useModeStore((s) => s.dismissBlockedNotice);
	const setMode = useModeStore((s) => s.setMode);
	const blocked = useBlockedReasons();
	const reason = notice ? blocked[notice] : null;

	if (!notice || !reason) return null;

	const canFixInTimetable = notice === "operate" && blocked.timetable === null;

	return (
		<div
			role="status"
			className="absolute left-1/2 top-16 z-10 flex max-w-md -translate-x-1/2 items-center gap-2 rounded-xl border border-border bg-background/95 px-3 py-1.5 text-xs shadow-sm backdrop-blur-sm"
		>
			<span className="flex-1">
				{MODE_LABEL[notice]} is locked — {reason}
			</span>
			{canFixInTimetable ? (
				<Button
					variant="outline"
					size="xs"
					onClick={() => setMode("timetable")}
				>
					Open timetable
				</Button>
			) : null}
			<button type="button" className="underline" onClick={dismiss}>
				Dismiss
			</button>
		</div>
	);
}
