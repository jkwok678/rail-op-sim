import { FloppyDisk, ListMagnifyingGlass, X } from "@phosphor-icons/react";
import { formatSimTime, type OccupancyRow } from "@rail-op-sim/shared";
import type { ReactNode } from "react";
import { Button } from "#/components/ui/button";
import type { TimetableAnalysisState } from "#/hooks/useTimetableAnalysis";
import { platformWords, Section, TrainButton } from "./AnalysisSection";
import { ClashSections } from "./ClashSections";
import { DirectionList } from "./DirectionList";

const LABEL = "Analyse timetable";

export function AnalyseButton({
	blockedReason,
	run,
	children,
}: Pick<TimetableAnalysisState, "blockedReason" | "run"> & {
	children?: ReactNode;
}) {
	return (
		<Button
			variant="ghost"
			size={children ? "xs" : "icon-sm"}
			// why: a disabled button takes no pointer, so its title would never show the reason.
			aria-disabled={blockedReason !== null}
			className="aria-disabled:opacity-50"
			onClick={blockedReason === null ? run : undefined}
			aria-label={children ? undefined : LABEL}
			title={blockedReason ? `${LABEL}. ${blockedReason}.` : LABEL}
		>
			{children ?? <ListMagnifyingGlass />}
		</Button>
	);
}

function OccupancyList({ rows }: { rows: readonly OccupancyRow[] }) {
	// why: the sort keeps the order of place and time within each half.
	const ordered = [...rows].sort(
		(a, b) => Number(b.overfull) - Number(a.overfull),
	);
	return (
		<ul>
			{ordered.map((row) => (
				<OccupancyItem key={`${row.location}\0${row.from}`} row={row} />
			))}
		</ul>
	);
}

function OccupancyItem({ row }: { row: OccupancyRow }) {
	const { location, from, to, trains, platforms, overfull } = row;
	const time = formatSimTime(from);
	return (
		<li className="px-2 py-0.5">
			<span className={overfull ? "text-destructive" : undefined}>
				{overfull ? "* " : null}
				{location}
			</span>
			<span className="ml-1.5 tabular-nums">
				{from === to ? time : `${time} to ${formatSimTime(to)}`}
			</span>
			<span className="ml-1.5 text-muted-foreground">
				{`${trains.length} trains${platformWords(platforms)}`}
			</span>
			<span className="flex flex-wrap gap-x-2">
				{trains.map((train) => (
					<TrainButton key={`${train.ref}\0${train.run}`} train={train} />
				))}
			</span>
		</li>
	);
}

function SaveButton({
	outOfDate,
	save,
}: Pick<TimetableAnalysisState, "outOfDate" | "save">) {
	return (
		<Button
			variant="ghost"
			size="icon-xs"
			// why: a disabled button takes no pointer, so its title would never show the reason.
			aria-disabled={outOfDate}
			className="aria-disabled:opacity-50"
			onClick={outOfDate ? undefined : save}
			aria-label="Save analysis"
			title={
				outOfDate
					? "Save analysis. It is out of date, so run it again first."
					: "Save analysis as a CSV file"
			}
		>
			<FloppyDisk />
		</Button>
	);
}

export function AnalysisPanel({
	analysis,
	outOfDate,
	blockedReason,
	run,
	setRanges,
	save,
	close,
}: TimetableAnalysisState) {
	if (!analysis) return null;
	return (
		<section
			aria-label="Timetable analysis"
			className="flex max-h-2/5 shrink-0 flex-col border-t border-border text-[10px]"
		>
			<div className="flex items-center gap-1 border-b border-border py-0.5 pr-1 pl-2">
				<h2 className="flex-1 text-xs font-medium">Analysis</h2>
				<SaveButton outOfDate={outOfDate} save={save} />
				<Button
					variant="ghost"
					size="icon-xs"
					aria-label="Close analysis"
					title="Close analysis"
					onClick={close}
				>
					<X />
				</Button>
			</div>
			{outOfDate ? (
				<div
					role="status"
					className="flex items-center gap-1 border-b border-border py-0.5 pr-1 pl-2 text-amber-600 dark:text-amber-400"
				>
					<span className="flex-1">
						Out of date: the timetable, railway or minutes have changed.
					</span>
					<AnalyseButton blockedReason={blockedReason} run={run}>
						Run again
					</AnalyseButton>
				</div>
			) : null}
			<div className="min-h-0 overflow-y-auto pb-1">
				<Section
					title="Trains at one place together"
					note="* more trains than platforms"
					empty={analysis.occupancy.length === 0}
				>
					<OccupancyList rows={analysis.occupancy} />
				</Section>
				<ClashSections analysis={analysis} setRanges={setRanges} />
				<Section
					title="Directions"
					note="Worth checking, but there may be a good reason for each"
					empty={analysis.directions.length === 0}
				>
					<DirectionList findings={analysis.directions} />
				</Section>
			</div>
		</section>
	);
}
