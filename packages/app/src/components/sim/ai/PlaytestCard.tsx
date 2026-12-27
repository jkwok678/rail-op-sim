import { PlayCircle, X } from "@phosphor-icons/react";
import {
	formatSimTime,
	type Incident,
	type LateEvent,
	type PlaytestCounts,
	type PlaytestProgress,
	type PlaytestReport,
	type PlaytestWindow,
	type RefusalSummary,
	type StuckTrain,
	type UnreachedEntry,
} from "@rail-op-sim/shared";
import type { ReactNode } from "react";
import { contentRowKeys } from "#/components/sim/timetable/rowKeys";
import { Button } from "#/components/ui/button";
import {
	PLAYTEST_DURATION_OPTIONS,
	type PlaytestDuration,
	type TimetablePlaytestState,
} from "#/hooks/useTimetablePlaytest";
import { showCellCloseUp } from "#/lib/showOnMap";
import { useTimetableStore } from "#/store/timetable-store";

const LABEL = "Test timetable";

export function TestTimetableButton({
	blockedReason,
	openAndRun,
	children,
}: Pick<TimetablePlaytestState, "blockedReason" | "openAndRun"> & {
	children?: ReactNode;
}) {
	return (
		<Button
			variant="ghost"
			size={children ? "xs" : "icon-sm"}
			// why: a disabled button takes no pointer, so its title would never show the reason.
			aria-disabled={blockedReason !== null}
			className="aria-disabled:opacity-50"
			onClick={blockedReason === null ? openAndRun : undefined}
			aria-label={children ? undefined : LABEL}
			title={blockedReason ? `${LABEL}. ${blockedReason}.` : LABEL}
		>
			{children ?? <PlayCircle />}
		</Button>
	);
}

function CountItem({
	label,
	value,
	highlight = false,
}: {
	label: string;
	value: number;
	highlight?: boolean;
}) {
	return (
		<span
			className={
				highlight
					? "font-medium text-destructive tabular-nums"
					: "text-muted-foreground tabular-nums"
			}
		>
			{`${label}: ${value}`}
		</span>
	);
}

function ReportCounts({ counts }: { counts: PlaytestCounts }) {
	const items: { label: string; value: number; highlight?: boolean }[] = [
		{
			label: "Arr on time",
			value: counts.onTimeArrivals + counts.earlyArrivals,
		},
		{ label: "Arr late", value: counts.lateArrivals },
		{ label: "Dep on time", value: counts.onTimeDeps },
		{ label: "Dep late", value: counts.lateDeps },
		{ label: "Exit on time", value: counts.onTimeExits + counts.earlyExits },
		{ label: "Exit late", value: counts.lateExits },
		{ label: "Trains", value: counts.trainsStarted },
		{ label: "Finished", value: counts.trainsFinished },
		{
			label: "Removed",
			value: counts.trainsRemoved,
			highlight: counts.trainsRemoved > 0,
		},
		{
			label: "Missed stops",
			value: counts.missedStops,
			highlight: counts.missedStops > 0,
		},
		{ label: "SPADs", value: counts.spads, highlight: counts.spads > 0 },
		{ label: "Crashes", value: counts.crashes, highlight: counts.crashes > 0 },
		{
			label: "Derailments",
			value: counts.derailments,
			highlight: counts.derailments > 0,
		},
	];
	return (
		<div className="flex flex-wrap gap-x-2.5 gap-y-0.5">
			{items.map((item) => (
				<CountItem
					key={item.label}
					label={item.label}
					value={item.value}
					highlight={item.highlight ?? false}
				/>
			))}
		</div>
	);
}

function ReportSection({
	title,
	ariaLabel = title,
	children,
}: {
	title: string;
	ariaLabel?: string;
	children: ReactNode;
}) {
	return (
		<section aria-label={ariaLabel}>
			<h3 className="font-medium">{title}</h3>
			<ul className="space-y-0.5">{children}</ul>
		</section>
	);
}

function ServiceLink({
	serviceRef,
	headcode,
}: {
	serviceRef: string;
	headcode: string;
}) {
	return (
		<button
			type="button"
			className="font-medium underline"
			onClick={() => useTimetableStore.getState().selectService(serviceRef)}
		>
			{headcode}
		</button>
	);
}

function CellLink({
	cell,
	nearLocation,
}: Pick<StuckTrain, "cell" | "nearLocation">) {
	return (
		<button
			type="button"
			className="underline"
			title={`Show cell ${cell.gx}, ${cell.gy} on map`}
			onClick={() => showCellCloseUp(cell)}
		>
			{nearLocation ?? `(${cell.gx}, ${cell.gy})`}
		</button>
	);
}

function IncidentsSection({ count, items }: PlaytestReport["incidents"]) {
	if (count === 0) return null;
	const keys = contentRowKeys(
		items.map(
			(item: Incident) =>
				`${item.kind}\0${item.ref}\0${item.headcode}\0${item.time}\0${item.message}`,
		),
	);
	return (
		<ReportSection title={`Incidents (${count})`} ariaLabel="Incidents">
			{items.map((item, idx) => (
				<li
					key={keys.at(idx)}
					className="flex flex-wrap items-baseline gap-x-1.5"
				>
					<span className="text-muted-foreground tabular-nums">
						{formatSimTime(item.time)}
					</span>
					<ServiceLink serviceRef={item.ref} headcode={item.headcode} />
					<span className="text-destructive">{item.message}</span>
					{item.cell ? (
						<CellLink cell={item.cell} nearLocation={item.nearLocation} />
					) : null}
				</li>
			))}
		</ReportSection>
	);
}

function WorstLateSection({ items }: { items: readonly LateEvent[] }) {
	if (items.length === 0) return null;
	const keys = contentRowKeys(
		items.map(
			(item) =>
				`${item.ref}\0${item.headcode}\0${item.location}\0${item.booked}\0${item.actual}`,
		),
	);
	return (
		<ReportSection title="Worst late trains">
			{items.map((item, idx) => (
				<li
					key={keys.at(idx)}
					className="flex flex-wrap items-baseline gap-x-1.5"
				>
					<ServiceLink serviceRef={item.ref} headcode={item.headcode} />
					<span>{item.location}</span>
					<span className="text-muted-foreground tabular-nums">
						{`${formatSimTime(item.booked)} → ${formatSimTime(item.actual)}`}
					</span>
					<span className="text-amber-700 tabular-nums dark:text-amber-300">
						{`+${item.lateMins} min`}
					</span>
				</li>
			))}
		</ReportSection>
	);
}

function StuckTrainsSection({ items }: { items: readonly StuckTrain[] }) {
	if (items.length === 0) return null;
	const keys = contentRowKeys(
		items.map(
			(item) =>
				`${item.ref}\0${item.headcode}\0${item.cell.gx}\0${item.cell.gy}\0${item.waitReason}`,
		),
	);
	return (
		<ReportSection title="Stuck trains">
			{items.map((item, idx) => (
				<li
					key={keys.at(idx)}
					className="flex flex-wrap items-baseline gap-x-1.5"
				>
					<ServiceLink serviceRef={item.ref} headcode={item.headcode} />
					<span className="text-muted-foreground">{item.waitReason}</span>
					<CellLink cell={item.cell} nearLocation={item.nearLocation} />
					<span className="text-destructive tabular-nums">
						{`${item.waitedMins} min`}
					</span>
				</li>
			))}
		</ReportSection>
	);
}

function UnreachedSection({
	count,
	items,
}: {
	count: number;
	items: readonly UnreachedEntry[];
}) {
	if (count === 0) return null;
	const keys = contentRowKeys(
		items.map((item) => `${item.ref}\0${item.headcode}\0${item.status}`),
	);
	return (
		<ReportSection
			title={`Overdue, not reached (${count})`}
			ariaLabel="Unreached services"
		>
			{items.map((item, idx) => (
				<li
					key={keys.at(idx)}
					className="flex flex-wrap items-baseline gap-x-1.5"
				>
					<ServiceLink serviceRef={item.ref} headcode={item.headcode} />
					<span className="text-muted-foreground">{item.status}</span>
					{item.location ? <span>{item.location}</span> : null}
					<span className="text-muted-foreground tabular-nums">
						{formatSimTime(item.booked)}
					</span>
				</li>
			))}
		</ReportSection>
	);
}

function RefusalsSection({ items }: { items: readonly RefusalSummary[] }) {
	if (items.length === 0) return null;
	return (
		<ReportSection title="Refused commands">
			{items.map((item) => (
				<li
					key={item.command}
					className="flex items-baseline justify-between gap-2"
				>
					<span className="truncate font-mono">{item.command}</span>
					<span className="text-muted-foreground tabular-nums">
						{item.count}
					</span>
				</li>
			))}
		</ReportSection>
	);
}

/** why: a score for part of a timetable reads like one for all of it, so say how much was played. */
function partialText(win: PlaytestWindow): string | null {
	if (!win.aborted && !win.truncated) return null;
	const minutes = (end: number): string =>
		Math.floor((end - win.startTime) / 60).toLocaleString("en-GB");
	const why = win.aborted ? "cancelled" : "time limit";
	return `Partial, ${why}: ${minutes(win.reachedTime)} of ${minutes(win.endTime)} min`;
}

function ReportSummary({
	report,
	onAskAiToFix,
}: {
	report: PlaytestReport;
	onAskAiToFix?: ((report: PlaytestReport) => void) | undefined;
}) {
	const { window: win, score, counts } = report;
	const partial = partialText(win);

	return (
		<div className="space-y-1.5 px-2 py-1.5">
			<div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
				{score.scored ? (
					<span className="text-xs font-medium tabular-nums">
						{`${score.percent}% — ${score.rating}`}
					</span>
				) : (
					<span className="text-muted-foreground">{score.message}</span>
				)}
				{partial ? (
					<span className="rounded border border-amber-500/50 bg-amber-500/10 px-1 py-px text-amber-700 dark:text-amber-300">
						{partial}
					</span>
				) : null}
				<span className="ml-auto text-muted-foreground tabular-nums">
					{`${formatSimTime(win.startTime)}–${formatSimTime(win.reachedTime)}`}
				</span>
			</div>

			<ReportCounts counts={counts} />
			<IncidentsSection {...report.incidents} />
			<WorstLateSection items={report.worstLate} />
			<StuckTrainsSection items={report.stuckTrains} />
			<UnreachedSection
				count={report.unreached.count}
				items={report.unreached.items}
			/>
			<RefusalsSection items={report.topRefusals} />

			{onAskAiToFix ? (
				<div className="pt-0.5">
					<Button
						variant="outline"
						size="xs"
						onClick={() => onAskAiToFix(report)}
					>
						Ask AI to fix
					</Button>
				</div>
			) : null}

			<p className="text-muted-foreground">{report.caveat}</p>
		</div>
	);
}

function PlaytestHeader({
	duration,
	running,
	blockedReason,
	run,
	setDuration,
	cancel,
	close,
}: {
	duration: PlaytestDuration;
	running: boolean;
	blockedReason: string | null;
	run: () => void;
	setDuration: (duration: PlaytestDuration) => void;
	cancel: () => void;
	close: () => void;
}) {
	return (
		<div className="flex flex-wrap items-center gap-1 border-b border-border py-0.5 pr-1 pl-2">
			<h2 className="mr-1 text-xs font-medium">Test timetable</h2>
			<fieldset
				aria-label="Playtest duration"
				className="flex flex-wrap items-center gap-0.5 border-0 p-0"
			>
				{PLAYTEST_DURATION_OPTIONS.map((option) => (
					<Button
						key={String(option.value)}
						variant={duration === option.value ? "secondary" : "ghost"}
						size="xs"
						aria-pressed={duration === option.value}
						disabled={running}
						onClick={() => setDuration(option.value)}
					>
						{option.label}
					</Button>
				))}
			</fieldset>
			<div className="ml-auto flex items-center gap-1">
				{running ? (
					<Button variant="outline" size="xs" onClick={cancel}>
						Cancel
					</Button>
				) : (
					<TestTimetableButton blockedReason={blockedReason} openAndRun={run}>
						Run
					</TestTimetableButton>
				)}
				<Button
					variant="ghost"
					size="icon-xs"
					aria-label="Close playtest"
					title="Close playtest"
					onClick={close}
				>
					<X />
				</Button>
			</div>
		</div>
	);
}

function PlaytestProgressView({
	progress,
}: {
	progress: PlaytestProgress | null;
}) {
	const percent = progress ? Math.round(progress.fraction * 100) : 0;
	return (
		<div className="space-y-1 px-2 py-2">
			<div className="flex items-center justify-between gap-2 tabular-nums">
				<span>
					{progress
						? `${formatSimTime(progress.currentTime)} / ${formatSimTime(progress.endTime)}`
						: "Starting playtest…"}
				</span>
				{progress ? (
					<span className="text-muted-foreground">
						{`${progress.trainsRunning} running`}
					</span>
				) : null}
			</div>
			<div
				role="progressbar"
				aria-label="Playtest progress"
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={percent}
				className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
			>
				<div
					className="h-full bg-primary transition-[width]"
					style={{ width: `${percent}%` }}
				/>
			</div>
		</div>
	);
}

export function PlaytestCard({
	open,
	duration,
	running,
	progress,
	report,
	error,
	outOfDate,
	blockedReason,
	run,
	setDuration,
	cancel,
	close,
	onAskAiToFix,
}: TimetablePlaytestState & {
	onAskAiToFix?: ((report: PlaytestReport) => void) | undefined;
}) {
	if (!open) return null;

	return (
		<section
			aria-label="Timetable playtest"
			className="flex max-h-2/5 shrink-0 flex-col border-t border-border text-[10px]"
		>
			<PlaytestHeader
				duration={duration}
				running={running}
				blockedReason={blockedReason}
				run={() => run()}
				setDuration={setDuration}
				cancel={cancel}
				close={close}
			/>

			{outOfDate ? (
				<div
					role="status"
					className="flex items-center gap-1 border-b border-border py-0.5 pr-1 pl-2 text-amber-600 dark:text-amber-400"
				>
					<span className="flex-1">
						Out of date: the timetable or railway has changed.
					</span>
					<TestTimetableButton
						blockedReason={blockedReason}
						openAndRun={() => run()}
					>
						Run again
					</TestTimetableButton>
				</div>
			) : null}

			<div className="min-h-0 overflow-y-auto">
				{running ? <PlaytestProgressView progress={progress} /> : null}
				{error ? (
					<div role="alert" className="px-2 py-1.5 text-destructive">
						{error}
					</div>
				) : null}
				{!running && report ? (
					<ReportSummary report={report} onAskAiToFix={onAskAiToFix} />
				) : null}
			</div>
		</section>
	);
}
