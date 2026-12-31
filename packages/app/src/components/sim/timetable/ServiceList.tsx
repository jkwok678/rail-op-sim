import { Plus, Trash } from "@phosphor-icons/react";
import {
	actionTime,
	entriesInOrder,
	formatSimTime,
	type Service,
	type ServiceRef,
	type Timetable,
	type TimetableIssue,
} from "@rail-op-sim/shared";
import { type ReactNode, type Ref, useCallback, useMemo } from "react";
import { Button } from "#/components/ui/button";
import { placement } from "#/editor/placement";
import { isSelected } from "#/lib/timetableSelection";
import { useTimetableStore } from "#/store/timetable-store";
import { contentRowKeys } from "./rowKeys";
import { ServiceOrderChoice } from "./ServiceOrderChoice";
import { ServiceToolbar } from "./ServiceToolbar";
import { scrollNearest } from "./scrollNearest";

function countErrors(
	issues: readonly TimetableIssue[],
): ReadonlyMap<ServiceRef, number> {
	const counts = new Map<ServiceRef, number>();
	for (const { serviceRef, severity } of issues) {
		if (severity !== "error" || serviceRef === undefined) continue;
		counts.set(serviceRef, (counts.get(serviceRef) ?? 0) + 1);
	}
	return counts;
}

export function ServiceList({
	timetable,
	issues,
}: {
	timetable: Timetable;
	issues: TimetableIssue[];
}) {
	const order = useTimetableStore((s) => s.serviceOrder);
	const selectedServiceRef = useTimetableStore((s) => s.selectedServiceRef);
	const selectedCommentIndex = useTimetableStore((s) => s.selectedCommentIndex);
	const store = useTimetableStore.getState;
	const map = placement.current?.map ?? null;
	const shown = useMemo(
		() => entriesInOrder(timetable, order),
		[timetable, order],
	);
	const errorCounts = useMemo(() => countErrors(issues), [issues]);
	// why: a loaded timetable can hold two services with one headcode.
	const rowKeys = contentRowKeys(
		shown.map((entry) =>
			entry.kind === "comment" ? "comment" : `service ${entry.service.ref}`,
		),
	);
	const selection = { selectedServiceRef, selectedCommentIndex };
	const selectedRow = shown.findIndex((entry) => isSelected(entry, selection));
	// why: the selected entry must stay inside the column. A moved one keeps its row, so the ref must capture its place, or React never calls it again.
	const scrollSelected = useCallback(
		(node: HTMLElement | null) => {
			if (selectedRow >= 0) scrollNearest(node);
		},
		[selectedRow],
	);

	return (
		<div className="flex w-48 shrink-0 flex-col border-r border-border">
			<ServiceToolbar />
			<ServiceOrderChoice />
			<div className="flex-1 overflow-y-auto">
				{shown.map((entry, i) => {
					const { at } = entry;
					const selected = isSelected(entry, selection);
					const row = {
						selected,
						rowRef: selected ? scrollSelected : undefined,
					};
					if (entry.kind === "comment") {
						return (
							<EntryRow
								key={rowKeys[i]}
								{...row}
								className="bg-muted/50"
								deleteLabel={`Delete comment ${entry.text}`.trimEnd()}
								onSelect={() => store().selectComment(at)}
								onRemove={() => store().removeComment(at, map)}
							>
								<span className="block truncate text-[10px] font-medium text-muted-foreground">
									{entry.text.trim() || "(empty comment)"}
								</span>
							</EntryRow>
						);
					}
					const { service } = entry;
					return (
						<EntryRow
							key={rowKeys[i]}
							{...row}
							deleteLabel={`Delete ${service.ref}`}
							onSelect={() => store().selectService(service.ref)}
							onRemove={() => store().removeService(service.ref, map, at)}
							badge={<ErrorCount errors={errorCounts.get(service.ref) ?? 0} />}
						>
							<span className="block truncate font-medium">
								{service.ref || "(no headcode)"}
							</span>
							<span className="block truncate text-[10px] text-muted-foreground">
								{summariseService(service)}
							</span>
						</EntryRow>
					);
				})}
			</div>
			<div className="flex flex-col gap-1 p-2">
				<Button
					variant="outline"
					size="xs"
					onClick={() => store().addService(map)}
				>
					<Plus /> Add a service
				</Button>
				<Button
					variant="outline"
					size="xs"
					onClick={() => store().addComment(map)}
				>
					<Plus /> Add a comment
				</Button>
			</div>
		</div>
	);
}

function EntryRow({
	selected,
	rowRef,
	className = "",
	deleteLabel,
	onSelect,
	onRemove,
	badge,
	children,
}: {
	selected: boolean;
	rowRef: Ref<HTMLDivElement> | undefined;
	className?: string;
	deleteLabel: string;
	onSelect: () => void;
	onRemove: () => void;
	badge?: ReactNode;
	children: ReactNode;
}) {
	return (
		<div
			ref={rowRef}
			className={`group flex items-center gap-1 border-b border-border/50 px-2 py-1 ${
				selected ? "bg-accent" : className
			}`}
		>
			<button
				type="button"
				className="min-w-0 flex-1 text-left"
				onClick={onSelect}
				aria-current={selected}
			>
				{children}
			</button>
			{badge}
			<Button
				variant="ghost"
				size="icon-xs"
				className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
				aria-label={deleteLabel}
				onClick={onRemove}
			>
				<Trash />
			</Button>
		</div>
	);
}

function ErrorCount({ errors }: { errors: number }) {
	if (errors === 0) return null;
	return (
		<span
			className="shrink-0 bg-destructive/15 px-1 text-[10px] text-destructive tabular-nums"
			title={`${errors} ${errors === 1 ? "problem" : "problems"}`}
		>
			{errors}
		</span>
	);
}

function summariseService(service: Service): string {
	const locations = service.actions
		.map((a) => (a.kind === "stop" || a.kind === "pass" ? a.location : null))
		.filter((name): name is string => Boolean(name));
	const first = service.actions[0];
	const time = first ? actionTime(first) : null;
	const when = time === null ? "" : `${formatSimTime(time)} `;

	if (locations.length === 0) return `${when}${service.description ?? "—"}`;
	if (locations.length === 1) return `${when}${locations[0]}`;
	return `${when}${locations[0]} → ${locations[locations.length - 1]}`;
}
