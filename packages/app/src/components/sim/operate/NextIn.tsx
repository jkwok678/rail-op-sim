import { formatSimTime, type UpcomingTrainView } from "@rail-op-sim/shared";
import { useState } from "react";
import { TrainTimetable } from "#/components/sim/operate/TrainTimetable";
import { Button } from "#/components/ui/button";
import { isEntryOccupied } from "#/lib/exitInfo";
import { toggleNextIn } from "#/lib/operateActions";
import { showCell } from "#/lib/showOnMap";
import { useOperateStore } from "#/store/operate-store";

/** why: one shared empty list keeps the selector stable before the first view. */
const NONE_UPCOMING: UpcomingTrainView[] = [];

const runKey = ({ ref, repeat }: UpcomingTrainView): string =>
	`${ref}#${repeat}`;

export function NextIn() {
	const shown = useOperateStore((s) => s.showNextIn);
	return (
		<>
			<div className="flex items-center justify-between border-t border-border px-3 py-1">
				<span className="font-medium">Next in</span>
				<Button
					variant="ghost"
					size="xs"
					aria-expanded={shown}
					aria-label={shown ? "Hide next in" : "Show next in"}
					onClick={toggleNextIn}
				>
					{shown ? "Hide" : "Show"}
				</Button>
			</div>
			{shown ? <UpcomingList /> : null}
		</>
	);
}

function UpcomingList() {
	const upcoming = useOperateStore((s) => s.view?.upcoming ?? NONE_UPCOMING);
	const [openKey, setOpenKey] = useState<string | null>(null);
	return (
		<section aria-label="Next in" className="border-t border-border py-1">
			{upcoming.length === 0 ? (
				<p className="px-3 text-muted-foreground">No trains still to come.</p>
			) : (
				<ul>
					{upcoming.map((train) => {
						const key = runKey(train);
						return (
							<UpcomingRow
								key={key}
								train={train}
								open={key === openKey}
								onToggle={() => setOpenKey(key === openKey ? null : key)}
							/>
						);
					})}
				</ul>
			)}
		</section>
	);
}

function UpcomingRow({
	train,
	open,
	onToggle,
}: {
	train: UpcomingTrainView;
	open: boolean;
	onToggle: () => void;
}) {
	const occupied = useOperateStore(
		(s) => s.view !== null && isEntryOccupied(s.view, train.due),
	);
	return (
		<li>
			<button
				type="button"
				aria-expanded={open}
				title={train.description || undefined}
				className="flex w-full gap-2 px-3 py-0.5 text-left outline-none hover:bg-muted/50 focus-visible:bg-muted"
				onClick={() => {
					showCell(train);
					onToggle();
				}}
			>
				<span className="shrink-0 tabular-nums">
					{formatSimTime(train.due)}
				</span>{" "}
				<span className="shrink-0 font-mono">{train.headcode}</span>{" "}
				<span className="min-w-0 flex-1 truncate text-muted-foreground">
					{train.from}
				</span>
				{occupied ? (
					<span className="shrink-0 text-amber-700 dark:text-amber-300">
						{" "}
						Entry occupied
					</span>
				) : null}
			</button>
			{open ? (
				<TrainTimetable
					entries={train.rows.map((row) => ({ ...row, state: "upcoming" }))}
					className="max-h-32 overflow-y-auto px-3 py-1"
				/>
			) : null}
		</li>
	);
}
