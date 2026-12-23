import {
	type ClashCheck,
	type ClashRow,
	formatSimTime,
	type TimetableAnalysis,
} from "@rail-op-sim/shared";
import { useState } from "react";
import { Input } from "#/components/ui/input";
import {
	type TimetableAnalysisState,
	useClashRanges,
} from "#/hooks/useTimetableAnalysis";
import { platformWords, Section, TrainButton } from "./AnalysisSection";

/** why: RailOS's box takes two digits. */
const MAX_MINUTES = 99;

function readMinutes(text: string): number | null {
	const minutes = Number(text);
	return /^\d+$/.test(text) && minutes <= MAX_MINUTES ? minutes : null;
}

export function ClashSections({
	analysis,
	setRanges,
}: Pick<TimetableAnalysisState, "setRanges"> & {
	analysis: TimetableAnalysis;
}) {
	const ranges = useClashRanges();
	return (
		<>
			<ClashSection
				title="Arrivals close together"
				note="Trains with the same letter share an earlier place"
				check={analysis.arrivals}
				minutes={ranges.arrivals}
				onMinutes={(arrivals) => setRanges({ arrivals })}
			/>
			<ClashSection
				title="Departures close together"
				note="Trains with the same letter share a later place"
				check={analysis.departures}
				minutes={ranges.departures}
				onMinutes={(departures) => setRanges({ departures })}
			/>
		</>
	);
}

function ClashSection({
	title,
	note,
	check,
	minutes,
	onMinutes,
}: {
	title: string;
	note: string;
	check: ClashCheck;
	minutes: number;
	onMinutes: (minutes: number) => void;
}) {
	// why: the sort keeps the order of place and time within each half.
	const ordered = [...check.rows].sort(
		(a, b) => Number(b.full) - Number(a.full),
	);
	return (
		<Section
			title={title}
			note={`${note}. * one letter has as many trains as there are platforms`}
			empty={ordered.length === 0}
			controls={
				<MinutesInput
					label={`${title}: minutes apart`}
					minutes={minutes}
					onCommit={onMinutes}
				/>
			}
		>
			<ul>
				{ordered.map((row) => (
					<ClashItem
						key={[
							row.location,
							...row.trains.map(
								({ ref, run, time }) => `${ref} ${run} ${time}`,
							),
						].join("\0")}
						row={row}
					/>
				))}
			</ul>
		</Section>
	);
}

function MinutesInput({
	label,
	minutes,
	onCommit,
}: {
	label: string;
	minutes: number;
	onCommit: (minutes: number) => void;
}) {
	const [text, setText] = useState(String(minutes));
	return (
		<div className="flex items-center gap-1.5 px-2 py-0.5 text-muted-foreground">
			<span>Within</span>
			<Input
				type="number"
				min={0}
				max={MAX_MINUTES}
				step={1}
				value={text}
				aria-label={label}
				aria-invalid={readMinutes(text) === null}
				className="w-14 tabular-nums"
				onChange={({ target: { value } }) => {
					setText(value);
					const next = readMinutes(value);
					if (next !== null) onCommit(next);
				}}
				onBlur={() => setText(String(minutes))}
			/>
			<span>min (0 is the same minute)</span>
		</div>
	);
}

function ClashItem({ row }: { row: ClashRow }) {
	const { location, trains, platforms, full } = row;
	return (
		<li className="px-2 py-0.5">
			<span className={full ? "text-destructive" : undefined}>
				{full ? "* " : null}
				{location}
			</span>
			<span className="ml-1.5 text-muted-foreground">
				{`${trains.length} trains${platformWords(platforms)}`}
			</span>
			<span className="flex flex-wrap gap-x-2">
				{trains.map((train) => (
					<span key={`${train.ref}\0${train.run}`}>
						<TrainButton train={train} />
						<span className="ml-1 tabular-nums">
							{`${formatSimTime(train.time)} ${train.letter}`}
						</span>
					</span>
				))}
			</span>
		</li>
	);
}
