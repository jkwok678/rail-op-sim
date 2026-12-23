import { Plus, Trash } from "@phosphor-icons/react";
import {
	actionTime,
	formatSimTime,
	issuesForService,
	type Service,
	type ServiceRef,
	servicesInOrder,
	type TimetableIssue,
} from "@rail-op-sim/shared";
import { useCallback, useMemo } from "react";
import { Button } from "#/components/ui/button";
import { useTimetableStore } from "#/store/timetable-store";
import { ServiceOrderChoice } from "./ServiceOrderChoice";
import { ServiceToolbar } from "./ServiceToolbar";
import { scrollNearest } from "./scrollNearest";

export function ServiceList({
	services,
	issues,
	selectedRef,
	onSelect,
	onAdd,
	onRemove,
}: {
	services: Service[];
	issues: TimetableIssue[];
	selectedRef: ServiceRef | null;
	onSelect: (ref: ServiceRef) => void;
	onAdd: () => void;
	onRemove: (ref: ServiceRef, at: number) => void;
}) {
	const order = useTimetableStore((s) => s.serviceOrder);
	const shown = useMemo(
		() => servicesInOrder(services, order),
		[services, order],
	);
	const selectedRow = shown.findIndex((s) => s.service.ref === selectedRef);
	// why: the selected service must stay inside the column. A moved one keeps its row, so the ref must capture its place, or React never calls it again.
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
				{shown.map(({ service, at }) => {
					const errors = issuesForService(issues, service.ref).filter(
						(i) => i.severity === "error",
					).length;
					const selected = service.ref === selectedRef;
					return (
						<div
							key={service.ref}
							ref={selected ? scrollSelected : undefined}
							className={`group flex items-center gap-1 border-b border-border/50 px-2 py-1 ${
								selected ? "bg-accent" : ""
							}`}
						>
							<button
								type="button"
								className="min-w-0 flex-1 text-left"
								onClick={() => onSelect(service.ref)}
								aria-current={selected}
							>
								<span className="block truncate font-medium">
									{service.ref || "(no headcode)"}
								</span>
								<span className="block truncate text-[10px] text-muted-foreground">
									{summariseService(service)}
								</span>
							</button>
							{errors > 0 ? (
								<span
									className="shrink-0 bg-destructive/15 px-1 text-[10px] text-destructive tabular-nums"
									title={`${errors} ${errors === 1 ? "problem" : "problems"}`}
								>
									{errors}
								</span>
							) : null}
							<Button
								variant="ghost"
								size="icon-xs"
								className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
								aria-label={`Delete ${service.ref}`}
								onClick={() => onRemove(service.ref, at)}
							>
								<Trash />
							</Button>
						</div>
					);
				})}
			</div>
			<Button variant="outline" size="xs" className="m-2" onClick={onAdd}>
				<Plus /> Add a service
			</Button>
		</div>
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
