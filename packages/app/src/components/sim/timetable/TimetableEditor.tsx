import { ArrowDown, ArrowUp, Plus, Trash } from "@phosphor-icons/react";
import {
	type Action,
	actionEndTime,
	actionTime,
	applyPatch,
	createDefaultTrainSpec,
	createsTrain,
	getLocationNames,
	isOneOf,
	isStartAction,
	issuesForService,
	MAX_SERVICE_REF_LENGTH,
	type Patch,
	type Repeat,
	type Service,
	type ServiceRef,
	type SimTime,
	type TimetableIssue,
	type TrainSpec,
} from "@rail-op-sim/shared";
import { type ReactNode, type Ref, useCallback, useMemo } from "react";
import {
	PlaytestCard,
	TestTimetableButton,
} from "#/components/sim/ai/PlaytestCard";
import { Button } from "#/components/ui/button";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { placement } from "#/editor/placement";
import { useTimetableAnalysis } from "#/hooks/useTimetableAnalysis";
import { useTimetablePlaytest } from "#/hooks/useTimetablePlaytest";
import { useEditorStore } from "#/store/editor-store";
import {
	type PendingCellPick,
	useTimetableStore,
} from "#/store/timetable-store";
import { ActionForm } from "./ActionForm";
import { ActionKindField } from "./ActionKindField";
import { AnalyseButton, AnalysisPanel } from "./AnalysisPanel";
import {
	ACTION_KIND_GROUPS,
	ACTION_KIND_OPTIONS,
	ACTION_KINDS,
	actionKindLabel,
	createAction,
	describeAction,
} from "./actionKinds";
import { CommentDetail } from "./CommentDetail";
import { HeadcodeField, NumberField, TextField, TimeField } from "./fields";
import { HistoryButtons } from "./HistoryButtons";
import { contentRowKeys, useStableRowKeys } from "./rowKeys";
import { ServiceList } from "./ServiceList";
import { ServiceTools } from "./ServiceTools";
import { scrollNearest } from "./scrollNearest";

/** why: the map is read from the placement controller so the store can re-validate without importing Pixi. */
export function TimetableEditor() {
	const timetable = useTimetableStore((s) => s.timetable);
	const issues = useTimetableStore((s) => s.issues);
	const selectedServiceRef = useTimetableStore((s) => s.selectedServiceRef);
	const loadError = useTimetableStore((s) => s.loadError);
	const store = useTimetableStore.getState;
	const analysis = useTimetableAnalysis();
	const playtest = useTimetablePlaytest();

	const selected = timetable.services.find((s) => s.ref === selectedServiceRef);

	return (
		<aside
			aria-label="Timetable editor"
			className="flex min-h-0 flex-1 flex-col text-xs"
			onBlur={() => store().endFieldEdit()}
		>
			<Header>
				<AnalyseButton {...analysis} />
				<TestTimetableButton {...playtest} />
			</Header>

			{loadError ? (
				<div
					role="alert"
					className="flex items-start gap-2 border-b border-border bg-destructive/10 px-3 py-1.5 text-[10px] text-destructive"
				>
					<span className="flex-1">{loadError}</span>
					<button
						type="button"
						className="underline"
						onClick={() => store().setLoadError(null)}
					>
						Dismiss
					</button>
				</div>
			) : null}

			<div className="flex min-h-0 flex-1">
				<ServiceList timetable={timetable} issues={issues} />

				<div className="flex min-w-0 flex-1 flex-col">
					<EntryDetail service={selected} />

					<IssuePanel
						issues={selected ? issuesForService(issues, selected.ref) : issues}
						onSelect={({ serviceRef, actionIndex }) => {
							if (serviceRef === undefined) return;
							store().selectService(serviceRef, actionIndex);
						}}
					/>
				</div>
			</div>

			<AnalysisPanel {...analysis} />
			<PlaytestCard {...playtest} />
		</aside>
	);
}

function EntryDetail({ service }: { service: Service | undefined }) {
	const timetable = useTimetableStore((s) => s.timetable);
	const commentIndex = useTimetableStore((s) => s.selectedCommentIndex);
	const selectedActionIndex = useTimetableStore((s) => s.selectedActionIndex);
	const pendingCellPick = useTimetableStore((s) => s.pendingCellPick);
	const trackStatus = useEditorStore((s) => s.trackStatus);
	const locations = useMemo(() => {
		const map = placement.current?.map;
		// why: trackStatus is republished after every map edit, including a rename, so this list follows a platform renamed under a booked service.
		if (!map || !trackStatus) return [];
		return getLocationNames(map);
	}, [trackStatus]);

	if (service) {
		return (
			<ServiceDetail
				service={service}
				locations={locations}
				otherRefs={timetable.services
					.map((s) => s.ref)
					.filter((ref) => ref !== service.ref)}
				selectedActionIndex={selectedActionIndex}
				pendingCellPick={pendingCellPick}
			/>
		);
	}
	const comment =
		commentIndex === null ? undefined : timetable.comments?.[commentIndex];
	if (comment && commentIndex !== null) {
		return <CommentDetail at={commentIndex} text={comment.text} />;
	}
	return (
		<p className="p-3 text-muted-foreground">
			{timetable.services.length === 0
				? "No services yet. Add one to begin."
				: "Choose a service on the left."}
		</p>
	);
}

function Header({ children }: { children: ReactNode }) {
	const timetable = useTimetableStore((s) => s.timetable);
	const setTitle = useTimetableStore((s) => s.setTitle);
	const setStartTime = useTimetableStore((s) => s.setStartTime);
	const map = placement.current?.map ?? null;

	return (
		<div className="flex items-end gap-2 border-b border-border p-2">
			<div className="flex-1">
				<TextField
					label="Timetable"
					value={timetable.title ?? ""}
					placeholder="Untitled"
					onCommit={(title) => setTitle(title, map)}
				/>
			</div>
			<div className="w-24">
				<TimeField
					label="Day starts"
					value={timetable.startTime}
					onCommit={(startTime) => setStartTime(startTime, map)}
				/>
			</div>
			<div className="flex">
				<HistoryButtons />
				{children}
			</div>
		</div>
	);
}

function ServiceDetail({
	service,
	locations,
	otherRefs,
	selectedActionIndex,
	pendingCellPick,
}: {
	service: Service;
	locations: string[];
	otherRefs: ServiceRef[];
	selectedActionIndex: number | null;
	pendingCellPick: PendingCellPick | null;
}) {
	const store = useTimetableStore.getState;
	const map = placement.current?.map ?? null;
	const actionKeys = useStableRowKeys(service.actions, service.ref);
	// why: a moved action keeps its row key, so the ref must capture the index; a capture-free callback keeps one identity and React never calls it again.
	const scrollSelectedAction = useCallback(
		(node: HTMLElement | null) => {
			if (selectedActionIndex !== null) scrollNearest(node);
		},
		[selectedActionIndex],
	);
	const first = service.actions[0];
	// why: a follow-on service inherits its train, so showing a spec would invite values the engine ignores.
	const needsTrain = Boolean(
		first && isStartAction(first) && createsTrain(first),
	);

	return (
		<div className="min-h-0 flex-1 overflow-y-auto p-2">
			<div className="flex gap-2">
				<div className="w-28">
					<HeadcodeField
						value={service.ref}
						taken={otherRefs}
						maxLength={MAX_SERVICE_REF_LENGTH}
						onCommit={(ref) => store().updateService(service.ref, { ref }, map)}
					/>
				</div>
				<div className="flex-1">
					<TextField
						label="Description"
						value={service.description ?? ""}
						placeholder="Ashfield to Barton"
						onCommit={(description) =>
							store().updateService(service.ref, { description }, map)
						}
					/>
				</div>
			</div>

			{needsTrain ? (
				<TrainSpecFields
					spec={service.train ?? createDefaultTrainSpec()}
					onCommit={(train) =>
						store().updateService(service.ref, { train }, map)
					}
				/>
			) : null}
			{!needsTrain && service.train ? (
				<UnusedTrain
					onRemove={() =>
						store().updateService(service.ref, { train: undefined }, map)
					}
				/>
			) : null}

			<RepeatFields
				repeat={service.repeat}
				onCommit={(repeat) =>
					store().updateService(service.ref, { repeat }, map)
				}
			/>

			<ServiceTools service={service} />

			<div className="mt-3 mb-1 flex items-center justify-between">
				<span className="font-medium">Actions</span>
				<AddActionButton service={service} />
			</div>

			{service.actions.length === 0 ? (
				<p className="text-[10px] text-muted-foreground italic">
					A service needs a start, and a finish.
				</p>
			) : null}

			<ol className="space-y-1">
				{service.actions.map((action, index) => {
					const key = actionKeys.at(index);
					if (key === undefined) throw new Error("action row key missing");
					return (
						<ActionRow
							key={key}
							service={service}
							action={action}
							index={index}
							expanded={selectedActionIndex === index}
							scrollRef={
								selectedActionIndex === index ? scrollSelectedAction : undefined
							}
							locations={locations}
							otherRefs={otherRefs}
							pendingCellPick={
								pendingCellPick?.serviceRef === service.ref &&
								pendingCellPick.actionIndex === index
									? pendingCellPick
									: null
							}
						/>
					);
				})}
			</ol>
		</div>
	);
}

function TrainSpecFields({
	spec,
	onCommit,
}: {
	spec: TrainSpec;
	onCommit: (spec: TrainSpec) => void;
}) {
	const set = (changes: Patch<TrainSpec>): void =>
		onCommit(applyPatch(spec, changes));

	return (
		<fieldset className="mt-2 border border-border p-2">
			<legend className="px-1 text-[10px] text-muted-foreground">Train</legend>
			<div className="grid grid-cols-3 gap-1.5">
				<NumberField
					label="Start (km/h)"
					value={spec.startSpeedKmh}
					min={0}
					onCommit={(startSpeedKmh) => set({ startSpeedKmh })}
				/>
				<NumberField
					label="Max (km/h)"
					value={spec.maxSpeedKmh}
					min={1}
					onCommit={(maxSpeedKmh) => set({ maxSpeedKmh })}
				/>
				<NumberField
					label="Mass (t)"
					value={spec.massTonnes}
					min={1}
					onCommit={(massTonnes) => set({ massTonnes })}
				/>
				<NumberField
					label="Brake (t)"
					value={spec.brakeForceTonnes}
					min={1}
					onCommit={(brakeForceTonnes) => set({ brakeForceTonnes })}
				/>
				<NumberField
					label="Power (kW)"
					value={spec.powerKw}
					min={0}
					onCommit={(powerKw) => set({ powerKw })}
				/>
				<NumberField
					label="Signaller (km/h)"
					value={spec.signallerSpeedKmh ?? 0}
					min={0}
					onCommit={(value) =>
						set({ signallerSpeedKmh: value > 0 ? value : undefined })
					}
				/>
			</div>
		</fieldset>
	);
}

/** why: kept until the author removes it, since a reversed service, or one given the wrong kind of start, may still need it. */
function UnusedTrain({ onRemove }: { onRemove: () => void }) {
	return (
		<div className="mt-2 flex items-center justify-between border border-border px-2 py-1">
			<span className="text-[10px] text-muted-foreground">
				Train type, not used by this start
			</span>
			<Button variant="outline" size="xs" onClick={onRemove}>
				Remove train type
			</Button>
		</div>
	);
}

function RepeatFields({
	repeat,
	onCommit,
}: {
	repeat: Repeat | undefined;
	onCommit: (repeat: Repeat | undefined) => void;
}) {
	if (!repeat) {
		return (
			<div className="mt-2 flex items-center justify-between border border-border px-2 py-1">
				<span className="text-[10px] text-muted-foreground">Repeat</span>
				<Button
					variant="outline"
					size="xs"
					onClick={() =>
						onCommit({ intervalMinutes: 30, headcodeIncrement: 1, count: 1 })
					}
				>
					<Plus /> Add repeat
				</Button>
			</div>
		);
	}

	const set = (changes: Partial<Repeat>): void =>
		onCommit({ ...repeat, ...changes });

	return (
		<fieldset className="mt-2 border border-border p-2">
			<legend className="px-1 text-[10px] text-muted-foreground">Repeat</legend>
			<div className="grid grid-cols-3 gap-1.5">
				<NumberField
					label="Interval (min)"
					value={repeat.intervalMinutes}
					min={1}
					onCommit={(intervalMinutes) => set({ intervalMinutes })}
				/>
				<NumberField
					label="Headcode +"
					value={repeat.headcodeIncrement}
					min={0}
					onCommit={(headcodeIncrement) => set({ headcodeIncrement })}
				/>
				<NumberField
					label="Count"
					value={repeat.count}
					min={1}
					onCommit={(count) => set({ count })}
				/>
			</div>
			<div className="mt-1.5 flex justify-end">
				<Button variant="ghost" size="xs" onClick={() => onCommit(undefined)}>
					Remove repeat
				</Button>
			</div>
		</fieldset>
	);
}

function AddActionButton({ service }: { service: Service }) {
	const store = useTimetableStore.getState;
	const map = placement.current?.map ?? null;

	const add = (kind: Action["kind"]): void => {
		// why: the new action is seeded from the one before it, so a stopping pattern is a time change rather than retyping every field.
		const previous = service.actions[service.actions.length - 1];
		const previousTime = previous ? actionTime(previous) : null;
		const action = createAction(kind, {
			time: previousTime ?? undefined,
		});
		store().addAction(service.ref, action, map);
		store().selectAction(service.actions.length);
	};

	return (
		<Select
			value=""
			onValueChange={(kind) => {
				if (isOneOf(ACTION_KINDS, kind)) add(kind);
			}}
		>
			<SelectTrigger size="sm" className="w-48" aria-label="Add an action">
				<SelectValue placeholder="Add an action…" />
			</SelectTrigger>
			<SelectContent>
				{ACTION_KIND_GROUPS.map((group) => (
					<SelectGroup key={group}>
						<SelectLabel>{group}</SelectLabel>
						{ACTION_KIND_OPTIONS.filter((o) => o.group === group).map((o) => (
							<SelectItem key={o.kind} value={o.kind}>
								{o.label}
							</SelectItem>
						))}
					</SelectGroup>
				))}
			</SelectContent>
		</Select>
	);
}

/** why: "Remain here" has no time, so a finish chosen in its place takes the one before it. */
function timeBefore(service: Service, index: number): SimTime | null {
	const previous = service.actions[index - 1];
	return previous ? actionEndTime(previous) : null;
}

function ActionRow({
	service,
	action,
	index,
	expanded,
	scrollRef,
	locations,
	otherRefs,
	pendingCellPick,
}: {
	service: Service;
	action: Action;
	index: number;
	expanded: boolean;
	/** why: set on the selected row so a key that moves the selection can scroll to it. */
	scrollRef?: Ref<HTMLLIElement> | undefined;
	locations: string[];
	otherRefs: ServiceRef[];
	pendingCellPick: PendingCellPick | null;
}) {
	const store = useTimetableStore.getState;
	const map = placement.current?.map ?? null;
	const last = service.actions.length - 1;

	return (
		<li ref={scrollRef} className="border border-border">
			<div className="flex items-center gap-1 px-1.5 py-1">
				<button
					type="button"
					className="min-w-0 flex-1 text-left"
					onClick={() => store().selectAction(expanded ? null : index)}
					aria-expanded={expanded}
				>
					<span className="block truncate">
						<span className="text-muted-foreground">
							{actionKindLabel(action.kind)}
						</span>
						<span className="ml-1.5 tabular-nums">
							{describeAction(action)}
						</span>
					</span>
				</button>
				<Button
					variant="ghost"
					size="icon-xs"
					disabled={index === 0}
					aria-label={`Move ${actionKindLabel(action.kind)} up`}
					onClick={() => store().moveAction(service.ref, index, index - 1, map)}
				>
					<ArrowUp />
				</Button>
				<Button
					variant="ghost"
					size="icon-xs"
					disabled={index === last}
					aria-label={`Move ${actionKindLabel(action.kind)} down`}
					onClick={() => store().moveAction(service.ref, index, index + 1, map)}
				>
					<ArrowDown />
				</Button>
				<Button
					variant="ghost"
					size="icon-xs"
					aria-label={`Remove ${actionKindLabel(action.kind)}`}
					onClick={() => store().removeAction(service.ref, index, map)}
				>
					<Trash />
				</Button>
			</div>

			{expanded ? (
				<div className="space-y-1.5 border-t border-border/50 p-1.5">
					<ActionKindField
						action={action}
						timeBefore={timeBefore(service, index)}
						onChange={(next) =>
							store().updateAction(service.ref, index, next, map)
						}
					/>
					<ActionForm
						action={action}
						locations={locations}
						otherRefs={otherRefs}
						selfRef={service.ref}
						pendingPick={pendingCellPick}
						onChange={(next) =>
							store().updateAction(service.ref, index, next, map)
						}
						onPick={(field, exitIndex) =>
							store().beginCellPick({
								serviceRef: service.ref,
								actionIndex: index,
								field,
								exitIndex,
							})
						}
					/>
				</div>
			) : null}
		</li>
	);
}

function IssuePanel({
	issues,
	onSelect,
}: {
	issues: TimetableIssue[];
	onSelect: (issue: TimetableIssue) => void;
}) {
	if (issues.length === 0) {
		return (
			<div className="border-t border-border px-2 py-1 text-[10px] text-muted-foreground">
				No problems.
			</div>
		);
	}

	const issueKeys = contentRowKeys(
		issues.map(
			(issue) =>
				`${issue.severity}\0${issue.code}\0${issue.serviceRef ?? ""}\0${issue.actionIndex ?? ""}\0${issue.message}`,
		),
	);
	return (
		<ul className="max-h-28 shrink-0 overflow-y-auto border-t border-border">
			{issues.map((issue, i) => {
				const key = issueKeys.at(i);
				if (key === undefined) throw new Error("issue row key missing");
				return (
					<li key={key}>
						<button
							type="button"
							className={`block w-full px-2 py-0.5 text-left text-[10px] ${
								issue.severity === "error"
									? "text-destructive"
									: "text-amber-600 dark:text-amber-400"
							}`}
							onClick={() => onSelect(issue)}
						>
							{issue.message}
						</button>
					</li>
				);
			})}
		</ul>
	);
}
