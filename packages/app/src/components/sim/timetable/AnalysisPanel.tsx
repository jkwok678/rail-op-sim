import { ListMagnifyingGlass, X } from "@phosphor-icons/react";
import {
	formatSimTime,
	type OccupancyRow,
	type PresentTrain,
} from "@rail-op-sim/shared";
import type { ReactNode } from "react";
import { Button } from "#/components/ui/button";
import type { TimetableAnalysisState } from "#/hooks/useTimetableAnalysis";
import { useTimetableStore } from "#/store/timetable-store";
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

function platformWords(platforms: number | null): string {
	if (platforms === null) return "";
	return `, ${platforms} platform${platforms === 1 ? "" : "s"}`;
}

function TrainButton({ train }: { train: PresentTrain }) {
	const selectService = useTimetableStore((s) => s.selectService);
	return (
		<button
			type="button"
			className="text-left underline"
			title={`Open ${train.ref}`}
			onClick={() => selectService(train.ref)}
		>
			{train.ref}
			{train.run > 0 ? ` (repeat ${train.run})` : null}
			{train.remainsHere ? " remains here" : null}
		</button>
	);
}

function Section({
	title,
	note,
	empty,
	children,
}: {
	title: string;
	note: string;
	empty: boolean;
	children: ReactNode;
}) {
	return (
		<section aria-label={title}>
			<h3 className="px-2 pt-1 font-medium">{title}</h3>
			<p className="px-2 text-muted-foreground">
				{empty ? "Nothing to report" : note}
			</p>
			{empty ? null : children}
		</section>
	);
}

export function AnalysisPanel({
	analysis,
	outOfDate,
	blockedReason,
	run,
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
						Out of date: the timetable or railway has changed.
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
