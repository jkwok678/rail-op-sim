import type { TrainTimetableEntry } from "@rail-op-sim/shared";
import { contentRowKeys } from "#/components/sim/timetable/rowKeys";
import { cn } from "#/lib/utils";

const TIMETABLE_ROW_CLASS: Record<TrainTimetableEntry["state"], string> = {
	done: "opacity-50 line-through",
	next: "font-semibold",
	upcoming: "opacity-80",
};

/** why: a long timetable would otherwise open on steps already done. Only its own box is scrolled, not the panel. */
function scrollToNext(list: HTMLUListElement | null): void {
	const next = list?.querySelector<HTMLLIElement>('[aria-current="step"]');
	if (list && next) list.scrollTop = next.offsetTop - list.offsetTop;
}

export function TrainTimetable({
	entries,
	className,
}: {
	entries: readonly TrainTimetableEntry[];
	className?: string;
}) {
	if (entries.length === 0) return null;
	const keys = contentRowKeys(
		entries.map((row) => `${row.time ?? ""}\0${row.label}\0${row.state}`),
	);
	return (
		<ul
			ref={scrollToNext}
			className={cn("space-y-0.5 font-mono text-[10px]", className)}
		>
			{entries.map((entry, index) => {
				const key = keys.at(index);
				if (key === undefined) throw new Error("timetable row key missing");
				return (
					<li
						key={key}
						aria-current={entry.state === "next" ? "step" : undefined}
						className={`flex gap-2 ${TIMETABLE_ROW_CLASS[entry.state]}`}
					>
						<span className="shrink-0 tabular-nums">{entry.time ?? "—"}</span>
						<span>{entry.label}</span>
					</li>
				);
			})}
		</ul>
	);
}
