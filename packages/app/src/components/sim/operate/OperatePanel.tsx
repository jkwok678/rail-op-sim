import {
	DotsThreeVertical,
	Minus,
	Pause,
	Play,
	Plus,
	Prohibit,
} from "@phosphor-icons/react";
import {
	formatSimTime,
	type RouteKind,
	type TrainView,
	timetableEntries,
} from "@rail-op-sim/shared";
import { Fragment, useCallback, useMemo, useState } from "react";
import { ActionsDue } from "#/components/sim/operate/ActionsDue";
import { Disruptions } from "#/components/sim/operate/Disruptions";
import { NextIn } from "#/components/sim/operate/NextIn";
import { TrainTimetable } from "#/components/sim/operate/TrainTimetable";
import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { useOperateClock } from "#/hooks/useOperateClock";
import {
	changeSpeed,
	chooseRouteKind,
	jumpClock,
	runOrPause,
	savePerformanceLog,
	setAllAutoRoutes,
	toggleCallOn,
	toggleLog,
	toggleRouteCancel,
	toggleSummary,
} from "#/lib/operateActions";
import {
	needsAttention,
	runLabel,
	speedLabel,
	trainStatusLabel,
} from "#/lib/operateText";
import {
	formatMinutes,
	formatWholeMinutes,
	type IncidentSeverity,
	summarisePerformance,
} from "#/lib/performanceSummary";
import { showTrain } from "#/lib/showOnMap";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { restartSimSession } from "#/store/sim-bridge";

/** why: the swatches use the colours RailOS draws for each route kind. */
const ROUTE_KINDS: { kind: RouteKind; label: string; swatch: string }[] = [
	{ kind: "auto", label: "Automatic", swatch: "bg-sky-500" },
	{ kind: "preferred", label: "Preferred", swatch: "bg-emerald-500" },
	{ kind: "unrestricted", label: "Unrestricted", swatch: "bg-red-500" },
];

const JUMPS: { minutes: number; label: string; name: string }[] = [
	{ minutes: 1, label: "+1m", name: "Move the clock on 1 minute" },
	{ minutes: 10, label: "+10m", name: "Move the clock on 10 minutes" },
	{ minutes: 60, label: "+1h", name: "Move the clock on 1 hour" },
];

export function OperatePanel() {
	const notice = useOperateStore((s) => s.notice);
	const showLog = useOperateStore((s) => s.showLog);
	const live = useOperateStore((s) => s.view !== null && s.status !== "error");

	return (
		<aside
			aria-label="Operate panel"
			className="flex min-h-0 flex-1 flex-col overflow-y-auto text-xs *:shrink-0"
		>
			<ClockControls />
			<ClockJump />
			<RouteControls />
			{notice ? (
				<p
					role="status"
					className="border-b border-border bg-amber-500/10 px-3 py-1.5 text-amber-700 dark:text-amber-300"
				>
					{notice}
				</p>
			) : null}
			<TrainList />
			<NextIn />
			<ActionsDue />
			<Disruptions />
			<PerformanceSummary />
			<div className="flex items-center justify-between border-t border-border px-3 py-1">
				<span className="font-medium">Performance log</span>
				<span className="flex items-center gap-1">
					<Button
						variant="ghost"
						size="xs"
						disabled={!live}
						onClick={savePerformanceLog}
					>
						Save log
					</Button>
					<Button variant="ghost" size="xs" onClick={toggleLog}>
						{showLog ? "Hide" : "Show"}
					</Button>
				</span>
			</div>
			{showLog ? <PerformanceLog /> : null}
		</aside>
	);
}

function useErrored(): boolean {
	return useOperateStore((s) => s.status === "error");
}

function ClockControls() {
	const { time, run, speed } = useOperateClock();
	const errored = useErrored();
	const running = run === "running";
	const live = time !== null && !errored;
	return (
		<div className="flex items-center gap-2 border-b border-border px-3 py-2">
			<div className="flex flex-1 flex-col">
				<span
					role="timer"
					className="font-mono text-lg tabular-nums"
					aria-label="Timetable clock"
				>
					{time ?? "--:--:--"}
				</span>
				<span className="text-[10px] text-muted-foreground">
					{runLabel(run)}
				</span>
			</div>
			<Button
				variant="ghost"
				size="icon-xs"
				aria-label="Slower"
				disabled={!live}
				onClick={() => changeSpeed(-1)}
			>
				<Minus />
			</Button>
			<span
				role="status"
				className="w-10 text-center tabular-nums"
				aria-label="Clock speed"
			>
				{speedLabel(speed)}
			</span>
			<Button
				variant="ghost"
				size="icon-xs"
				aria-label="Faster"
				disabled={!live}
				onClick={() => changeSpeed(1)}
			>
				<Plus />
			</Button>
			<Button size="sm" disabled={!live} onClick={runOrPause}>
				{running ? <Pause /> : <Play />}
				{running ? "Pause" : "Run"}
			</Button>
		</div>
	);
}

/** why: RailOS lets the clock be moved on only before the start or while paused. Running again drops a jump that was not applied. */
function ClockJump() {
	const run = useOperateStore((s) => s.view?.run);
	const errored = useErrored();
	if (errored || (run !== "prestart" && run !== "paused")) return null;
	return <ClockJumpControls />;
}

/** why: the clock cannot go back once it has moved, so the jump is built up here, where Reset can still undo it as in RailOS. */
function ClockJumpControls() {
	const time = useOperateStore((s) => s.view?.time ?? 0);
	const [minutes, setMinutes] = useState(0);
	return (
		<div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-1">
			<span className="flex-1 text-muted-foreground">Move clock on</span>
			{JUMPS.map((jump) => (
				<Button
					key={jump.minutes}
					variant="outline"
					size="xs"
					aria-label={jump.name}
					onClick={() => setMinutes((m) => m + jump.minutes)}
				>
					{jump.label}
				</Button>
			))}
			{minutes > 0 ? (
				<div className="flex w-full items-center gap-2">
					<span role="status" className="flex-1 tabular-nums">
						New time {formatSimTime(time + minutes * 60, true)}
					</span>
					<Button variant="ghost" size="xs" onClick={() => setMinutes(0)}>
						Reset
					</Button>
					<Button
						size="xs"
						onClick={() => {
							jumpClock(minutes);
							setMinutes(0);
						}}
					>
						Set clock
					</Button>
				</div>
			) : null}
		</div>
	);
}

function routeControlsHint(
	callOnArmed: boolean,
	cancelArmed: boolean,
	hasRouteStart: boolean,
): string {
	if (callOnArmed) return "Click the stop signal to call the waiting train on.";
	if (cancelArmed)
		return "Click a route's start to cancel it, or a signal on it to cut it there.";
	if (hasRouteStart) {
		return "Click a signal, buffers or exit to end the route, or track to route it through — right-click to abandon.";
	}
	return "Click a signal to start a route; click points to change them, or a level crossing to lower or raise it.";
}

function useRouteControlState() {
	const errored = useErrored();
	const routeKind = useOperateStore((s) => s.routeKind);
	const cancelArmed = useOperateStore((s) => s.cancelArmed);
	const callOnArmed = useOperateStore((s) => s.callOnArmed);
	const routeStart = useOperateStore((s) => s.routeStart);
	const run = useOperateStore((s) => s.view?.run);
	const canCallOn = useOperateStore(
		(s) => s.view?.trains.some((t) => t.callingOnAllowed) ?? false,
	);
	const actionDisabled = errored || !run || run === "paused";
	return {
		errored,
		routeKind,
		cancelArmed,
		callOnArmed,
		actionDisabled,
		callOnDisabled: actionDisabled || !canCallOn,
		hint: routeControlsHint(callOnArmed, cancelArmed, routeStart !== null),
	};
}

function RouteControls() {
	const {
		errored,
		routeKind,
		cancelArmed,
		callOnArmed,
		actionDisabled,
		callOnDisabled,
		hint,
	} = useRouteControlState();
	const kindActive = (kind: RouteKind) =>
		routeKind === kind && !cancelArmed && !callOnArmed;

	return (
		<div className="flex flex-col gap-1.5 border-b border-border px-3 py-2">
			<div
				role="radiogroup"
				aria-label="Route kind"
				className="flex flex-wrap gap-1"
			>
				{ROUTE_KINDS.map(({ kind, label, swatch }) => {
					const active = kindActive(kind);
					return (
						<Button
							key={kind}
							role="radio"
							aria-checked={active}
							variant={active ? "secondary" : "ghost"}
							size="xs"
							disabled={errored}
							onClick={() => chooseRouteKind(kind)}
						>
							<span className={`size-2 rounded-full ${swatch}`} />
							{label}
						</Button>
					);
				})}
				<Button
					aria-pressed={cancelArmed}
					variant={cancelArmed ? "destructive" : "ghost"}
					size="xs"
					disabled={errored}
					onClick={toggleRouteCancel}
				>
					<Prohibit />
					Cancel
				</Button>
			</div>
			<div className="flex flex-wrap gap-1">
				<Button
					variant="outline"
					size="xs"
					disabled={actionDisabled}
					title="Set an automatic route on every plain section between signals"
					onClick={() => void setAllAutoRoutes()}
				>
					<span className="size-2 rounded-full bg-sky-500" />
					Set all automatic
				</Button>
				<Button
					variant={callOnArmed ? "secondary" : "outline"}
					size="xs"
					aria-pressed={callOnArmed}
					disabled={callOnDisabled}
					title="Call a train standing at red onto an occupied platform (Shift+O)"
					onClick={toggleCallOn}
				>
					<span className="size-2 rounded-full bg-fuchsia-400" />
					Calling-on
				</Button>
			</div>
			<p className="text-[10px] text-muted-foreground">{hint}</p>
		</div>
	);
}

/** why: one shared empty list keeps the train selector stable before the first view. */
const NO_TRAINS: TrainView[] = [];

function SessionError() {
	const error = useOperateStore((s) => s.error);
	return (
		<div
			role="alert"
			className="flex flex-col gap-2 border-b border-border bg-destructive/10 p-3"
		>
			<p className="font-medium text-destructive">The simulation stopped</p>
			<p className="break-words text-muted-foreground">{error}</p>
			<div className="flex gap-2">
				<Button size="xs" onClick={restartSimSession}>
					Restart session
				</Button>
				<Button
					variant="outline"
					size="xs"
					onClick={() => useModeStore.getState().setMode("railway")}
				>
					Back to railway
				</Button>
			</div>
		</div>
	);
}

function TrainList() {
	const status = useOperateStore((s) => s.status);
	const trains = useOperateStore((s) => s.view?.trains ?? NO_TRAINS);
	const prestart = useOperateStore((s) => s.view?.run === "prestart");
	const [openId, setOpenId] = useState<number | null>(null);
	if (status === "error") {
		return (
			<div className="min-h-40 flex-1 overflow-y-auto">
				<SessionError />
			</div>
		);
	}
	if (status === "idle" || status === "loading") {
		return (
			<div className="flex min-h-40 flex-1 items-center justify-center gap-2 text-muted-foreground">
				<Spinner label="Starting the simulation" />
				<span>Starting the simulation…</span>
			</div>
		);
	}
	return (
		<div className="min-h-40 flex-1 overflow-y-auto">
			{trains.length === 0 ? (
				<p className="p-3 text-muted-foreground">
					{prestart
						? "The clock has not started. Press Run to start it — trains enter at their booked times."
						: "No trains on the railway yet."}
				</p>
			) : (
				<table className="w-full">
					<thead className="sticky top-0 bg-background text-left text-[10px] text-muted-foreground">
						<tr>
							<th className="px-3 py-1 font-normal">Train</th>
							<th className="py-1 font-normal">Status</th>
							<th className="py-1 font-normal">Next</th>
							<th className="py-1 pr-1 font-normal">
								<span className="sr-only">Controls</span>
							</th>
						</tr>
					</thead>
					<tbody>
						{trains.map((train) => (
							<TrainRow
								key={train.id}
								train={train}
								open={train.id === openId}
								onToggle={() =>
									setOpenId(train.id === openId ? null : train.id)
								}
							/>
						))}
					</tbody>
				</table>
			)}
		</div>
	);
}

function TrainRow({
	train,
	open,
	onToggle,
}: {
	train: TrainView;
	open: boolean;
	onToggle: () => void;
}) {
	const openTrainMenu = useOperateStore((s) => s.openTrainMenu);
	return (
		<>
			<tr
				className="cursor-pointer hover:bg-muted/50"
				onClick={() => {
					showTrain(train);
					onToggle();
				}}
				onContextMenu={(e) => {
					e.preventDefault();
					openTrainMenu(train.id, e.clientX, e.clientY);
				}}
				title={
					[train.description, train.reminder].filter(Boolean).join(" · ") ||
					undefined
				}
			>
				<td className="px-3 py-0.5 font-mono">
					{/* why: its click reaches the row, which does the work, so a keyboard and a pointer toggle once each. */}
					<button
						type="button"
						aria-expanded={open}
						className="cursor-pointer outline-none focus-visible:bg-muted"
					>
						{train.headcode}
					</button>
					{train.signallerControl ? (
						<span
							title="Signaller control"
							className="ml-1 inline-block rounded bg-amber-500/15 px-1 text-[9px] font-sans font-medium text-amber-700 dark:text-amber-300"
						>
							SC
						</span>
					) : null}
					{train.reminder ? (
						<span
							title={`Note: ${train.reminder}`}
							className="ml-1 inline-block rounded bg-sky-500/15 px-1 text-[9px] font-sans font-medium text-sky-700 dark:text-sky-300"
						>
							Note
						</span>
					) : null}
				</td>
				<td
					className={
						needsAttention(train)
							? "py-0.5 text-amber-700 dark:text-amber-300"
							: "py-0.5"
					}
				>
					{trainStatusLabel(train)}
				</td>
				<td className="py-0.5 text-muted-foreground">{train.next}</td>
				<td className="py-0.5 pr-1 text-right">
					<Button
						variant="ghost"
						size="icon-xs"
						aria-label={`Controls for ${train.headcode}`}
						aria-haspopup="menu"
						onClick={(e) => {
							e.stopPropagation();
							const box = e.currentTarget.getBoundingClientRect();
							openTrainMenu(train.id, box.left, box.bottom);
						}}
					>
						<DotsThreeVertical />
					</Button>
				</td>
			</tr>
			{open ? (
				<tr>
					<td colSpan={4} className="px-3">
						<OpenTimetable train={train} />
					</td>
				</tr>
			) : null}
		</>
	);
}

function OpenTimetable({ train }: { train: TrainView }) {
	const rows = useOperateStore((s) => s.timetables[train.id]);
	return (
		<TrainTimetable
			entries={timetableEntries(rows ?? [], train)}
			className="max-h-40 overflow-y-auto py-1"
		/>
	);
}

const SEVERITY_CLASS: Record<IncidentSeverity, string> = {
	warning: "text-amber-700 dark:text-amber-300",
	error: "text-destructive",
};

function SummaryTotals({
	summary,
}: {
	summary: ReturnType<typeof summarisePerformance>;
}) {
	return (
		<dl className="mt-1.5 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 border-t border-border pt-1.5">
			{summary.incidents.map((item) => {
				const valueText =
					item.unit === "minutes"
						? formatMinutes(item.value)
						: String(item.value);
				const valueClass =
					item.value > 0
						? `font-medium ${SEVERITY_CLASS[item.severity]}`
						: "text-muted-foreground";
				return (
					<Fragment key={item.label}>
						<dt className="text-muted-foreground">{item.label}</dt>
						<dd className={`text-right tabular-nums ${valueClass}`}>
							{valueText}
						</dd>
					</Fragment>
				);
			})}
			{summary.unreached ? (
				<>
					<dt className="text-muted-foreground">
						Locations trains failed to reach
					</dt>
					<dd className="text-right font-medium tabular-nums text-amber-700 dark:text-amber-300">
						{summary.unreached.count} (average{" "}
						{formatMinutes(summary.unreached.averageLateMins)} late)
					</dd>
				</>
			) : null}
			{summary.trainFailureHours > 0 ? (
				<>
					<dt className="text-muted-foreground">
						Mean hours between train failures
					</dt>
					<dd className="text-right tabular-nums">
						{summary.trainFailureHours}
					</dd>
				</>
			) : null}
			<dt className="text-muted-foreground">Maximum lateness</dt>
			<dd className="text-right tabular-nums">
				{formatWholeMinutes(summary.maxLateness.mins)}
			</dd>
		</dl>
	);
}

function PerformanceSummary() {
	const counters = useOperateStore((s) => s.view?.counters);
	const scoring = useOperateStore((s) => s.view?.scoring);
	const time = useOperateStore((s) => s.view?.time);
	const disruptions = useOperateStore((s) => s.view?.disruptions);
	const showSummary = useOperateStore((s) => s.showSummary);
	const summary = useMemo(
		() =>
			counters && scoring && disruptions && time !== undefined
				? summarisePerformance({ time, counters, scoring, disruptions })
				: null,
		[counters, scoring, disruptions, time],
	);
	if (!summary) return null;

	return (
		<>
			<div className="flex items-center justify-between gap-2 border-t border-border px-3 py-1">
				<div className="flex min-w-0 items-baseline gap-2">
					<span className="shrink-0 font-medium">Performance summary</span>
					<span className="truncate text-[10px] text-muted-foreground tabular-nums">
						{summary.headline.map((part, i) => (
							<Fragment key={part.text}>
								{i > 0 ? " · " : null}
								<span
									className={
										part.severity ? SEVERITY_CLASS[part.severity] : undefined
									}
								>
									{part.text}
								</span>
							</Fragment>
						))}
					</span>
				</div>
				<Button
					variant="ghost"
					size="xs"
					aria-expanded={showSummary}
					onClick={toggleSummary}
				>
					{showSummary ? "Hide" : "Show"}
				</Button>
			</div>
			{showSummary ? (
				<section
					aria-label="Performance summary"
					className="border-t border-border px-3 py-1.5 text-[10px]"
				>
					<p className="mb-1.5">
						{summary.score.scored ? (
							<>
								<span className="text-muted-foreground">Score </span>
								<span className="font-medium">{summary.score.percent}%</span>
								<span className="text-muted-foreground">
									{" "}
									· {summary.score.rating}
								</span>
							</>
						) : (
							<span className="text-muted-foreground">
								{summary.score.message}
							</span>
						)}
					</p>
					<table className="w-full tabular-nums">
						<thead className="text-muted-foreground">
							<tr>
								<th scope="col" className="py-0.5 text-left font-normal">
									<span className="sr-only">Event</span>
								</th>
								<th scope="col" className="py-0.5 text-right font-normal">
									On time
								</th>
								<th scope="col" className="py-0.5 text-right font-normal">
									Late
								</th>
								<th scope="col" className="py-0.5 text-right font-normal">
									Early
								</th>
								<th scope="col" className="py-0.5 text-right font-normal">
									<abbr title="Total minutes late" className="no-underline">
										Late min Σ
									</abbr>
								</th>
								<th scope="col" className="py-0.5 text-right font-normal">
									<abbr title="Total minutes early" className="no-underline">
										Early min Σ
									</abbr>
								</th>
							</tr>
						</thead>
						<tbody>
							{summary.events.map((row) => (
								<tr key={row.label}>
									<th
										scope="row"
										className="py-0.5 text-left font-normal text-muted-foreground"
									>
										{row.label}
									</th>
									<td className="py-0.5 text-right">{row.onTime}</td>
									<td className="py-0.5 text-right">{row.late}</td>
									<td className="py-0.5 text-right">{row.early ?? "—"}</td>
									<td className="py-0.5 text-right">{row.lateMins}</td>
									<td className="py-0.5 text-right">{row.earlyMins ?? "—"}</td>
								</tr>
							))}
						</tbody>
					</table>
					<SummaryTotals summary={summary} />
					{summary.maxLateness.line ? (
						<p className="mt-0.5 text-muted-foreground">
							{summary.maxLateness.line}
						</p>
					) : null}
				</section>
			) : null}
		</>
	);
}

const LEVEL_CLASS = {
	info: "",
	warning: "text-amber-700 dark:text-amber-300",
	error: "text-destructive",
};

/** why: one line of the log, so a stop just short of the end still counts as the end. */
const LOG_END_SLACK_PX = 16;

function isScrolledToEnd(box: HTMLElement): boolean {
	return (
		box.scrollHeight - box.scrollTop - box.clientHeight <= LOG_END_SLACK_PX
	);
}

function PerformanceLog() {
	const log = useOperateStore((s) => s.log);
	const [following, setFollowing] = useState(true);
	const newestSeq = log.at(-1)?.seq;
	// why: a restarted session empties the log in place, which need not scroll the box.
	if (newestSeq === undefined && !following) setFollowing(true);
	// why: the ref runs again for each new line, which keeps the newest in view. The number of lines would not do, as it stops at the store's limit. Only this box is scrolled, as `scrollIntoView` would scroll the panel as well.
	const scrollToEnd = useCallback(
		(node: HTMLDivElement | null) => {
			if (node && following && newestSeq !== undefined) {
				node.scrollTop = node.scrollHeight;
			}
		},
		[following, newestSeq],
	);
	return (
		<div
			ref={scrollToEnd}
			onScroll={(e) => setFollowing(isScrolledToEnd(e.currentTarget))}
			role="log"
			aria-label="Performance log"
			className="h-48 overflow-y-auto border-t border-border px-3 py-1 font-mono text-[10px]"
		>
			{log.map((line) => (
				<div key={line.seq} className={LEVEL_CLASS[line.level]}>
					{line.text}
				</div>
			))}
		</div>
	);
}
