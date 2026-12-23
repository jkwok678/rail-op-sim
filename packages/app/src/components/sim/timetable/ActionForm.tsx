import { Plus, Trash } from "@phosphor-icons/react";
import {
	type Action,
	type ActionOf,
	allowsWarning,
	applyPatch,
	type Cell,
	type Patch,
	type ServiceRef,
	type SimTime,
} from "@rail-op-sim/shared";
import type { ReactNode } from "react";
import { Button } from "#/components/ui/button";
import type { PendingCellPick } from "#/store/timetable-store";
import {
	CellField,
	CheckField,
	ChoiceField,
	NumberField,
	TextField,
	TimeField,
} from "./fields";
import { useStableRowKeys } from "./rowKeys";

export interface ActionFormProps {
	action: Action;
	onChange: (action: Action) => void;
	locations: string[];
	otherRefs: ServiceRef[];
	/** why: a shuttle can alternate with itself, so the current service is a valid partner. */
	selfRef?: ServiceRef | undefined;
	onPick: (field: PendingCellPick["field"], exitIndex?: number) => void;
	pendingPick: PendingCellPick | null;
}

interface FieldKit<A extends Action> {
	action: A;
	patch(changes: Patch<A>): void;
	refField(
		label: string,
		value: string,
		commit: (ref: ServiceRef) => void,
		allowSelf?: boolean,
	): ReactNode;
	locationField(value: string, commit: (name: string) => void): ReactNode;
	cellField(
		label: string,
		field: PendingCellPick["field"],
		value: Cell,
		commit: (cell: Cell) => void,
		exitIndex?: number,
	): ReactNode;
}

type Renderer<K extends Action["kind"]> = (
	kit: FieldKit<ActionOf<K>>,
) => ReactNode;

function timeField(kit: {
	action: { time: SimTime };
	patch(changes: { time: SimTime }): void;
}) {
	return (
		<TimeField
			label="Time"
			value={kit.action.time}
			onCommit={(time) => kit.patch({ time })}
		/>
	);
}

const startNewFields: Renderer<"startNew" | "startNewShuttle"> = (kit) => (
	<>
		{timeField(kit)}
		{/* why: rear then front is the pair that sets which way the train faces, matching the map. */}
		{kit.cellField("Rear", "rear", kit.action.rear, (rear) =>
			kit.patch({ rear }),
		)}
		{kit.cellField("Front", "front", kit.action.front, (front) =>
			kit.patch({ front }),
		)}
	</>
);

const fromRefFields: Renderer<"startNewService" | "startFromSplit"> = (kit) => (
	<>
		{timeField(kit)}
		{kit.refField("From service", kit.action.fromRef, (fromRef) =>
			kit.patch({ fromRef }),
		)}
	</>
);

const startShuttleFields: Renderer<"startShuttle"> = (kit) => (
	<>
		{timeField(kit)}
		{kit.refField("From feeder service", kit.action.fromRef, (fromRef) =>
			kit.patch({ fromRef }),
		)}
		{kit.refField(
			"Shuttle partner",
			kit.action.otherRef,
			(otherRef) => kit.patch({ otherRef }),
			true,
		)}
	</>
);

const startFromShuttleFields: Renderer<"startFromShuttle"> = (kit) => (
	<>
		{timeField(kit)}
		{kit.refField("From shuttle service", kit.action.fromRef, (fromRef) =>
			kit.patch({ fromRef }),
		)}
	</>
);

const splitFields: Renderer<"frontSplit" | "rearSplit"> = (kit) => (
	<>
		{timeField(kit)}
		{kit.refField("Portion becomes", kit.action.newRef, (newRef) =>
			kit.patch({ newRef }),
		)}
		<div className="grid grid-cols-2 gap-1.5">
			<NumberField
				label="Its share of mass (%)"
				value={kit.action.massPercent ?? 50}
				min={1}
				onCommit={(massPercent) => kit.patch({ massPercent })}
			/>
			<NumberField
				label="Its share of power (%)"
				value={kit.action.powerPercent ?? 50}
				min={0}
				onCommit={(powerPercent) => kit.patch({ powerPercent })}
			/>
		</div>
	</>
);

const otherRefField = (kit: FieldKit<ActionOf<"joinedBy" | "finishJoin">>) =>
	kit.refField("Other service", kit.action.otherRef, (otherRef) =>
		kit.patch({ otherRef }),
	);

const joinFields: Renderer<"joinedBy" | "finishJoin"> = (kit) => (
	<>
		{timeField(kit)}
		{otherRefField(kit)}
	</>
);

const nextRefFields: Renderer<"finishNewService" | "finishToShuttle"> = (
	kit,
) => (
	<>
		{timeField(kit)}
		{kit.refField(
			kit.action.kind === "finishToShuttle"
				? "Shuttle service"
				: "Next service",
			kit.action.nextRef,
			(nextRef) => kit.patch({ nextRef }),
		)}
	</>
);

const shuttleRemainFields: Renderer<"finishShuttleRemainHere"> = (kit) => (
	<>
		{timeField(kit)}
		{kit.refField(
			"Shuttle partner",
			kit.action.otherRef,
			(otherRef) => kit.patch({ otherRef }),
			true,
		)}
	</>
);

const shuttleHandoverFields: Renderer<"finishShuttleNewService"> = (kit) => (
	<>
		{timeField(kit)}
		{kit.refField(
			"Shuttle partner",
			kit.action.otherRef,
			(otherRef) => kit.patch({ otherRef }),
			true,
		)}
		{kit.refField("Next service", kit.action.nextRef, (nextRef) =>
			kit.patch({ nextRef }),
		)}
	</>
);

const stopFields: Renderer<"stop"> = (kit) => (
	<>
		{kit.locationField(kit.action.location, (location) =>
			kit.patch({ location }),
		)}
		{/* why: one time alone is RailOS's single-time stop, a departure at the first location and an arrival anywhere else. */}
		<div className="grid grid-cols-2 gap-1.5">
			<TimeField
				label="Arrive"
				value={kit.action.arrive}
				onCommit={(arrive) => kit.patch({ arrive })}
			/>
			<TimeField
				label="Depart"
				value={kit.action.depart}
				onCommit={(depart) => kit.patch({ depart })}
			/>
		</div>
		<NumberField
			label="Minimum dwell (s)"
			value={kit.action.minDwellSeconds ?? 0}
			min={0}
			onCommit={(minDwellSeconds) => kit.patch({ minDwellSeconds })}
		/>
	</>
);

const exitFields: Renderer<"finishExit"> = (kit) => (
	<>
		{timeField(kit)}
		<ExitList kit={kit} />
	</>
);

function ExitList({ kit }: { kit: FieldKit<ActionOf<"finishExit">> }) {
	const { exits } = kit.action;
	const keys = useStableRowKeys(exits, "exits");
	const setExit = (index: number, cell: Cell): void => {
		kit.patch({ exits: exits.map((c, i) => (i === index ? cell : c)) });
	};
	return (
		<>
			{/* why: any one of several exits finishes the service, so a diverted train still ends its day. */}
			{exits.map((exit, index) => {
				const key = keys.at(index);
				if (key === undefined) throw new Error("exit row key missing");
				return (
					<div key={key} className="flex items-end gap-1">
						<div className="flex-1">
							{kit.cellField(
								`Exit ${index + 1}`,
								"exit",
								exit,
								(cell) => setExit(index, cell),
								index,
							)}
						</div>
						<Button
							variant="ghost"
							size="icon-sm"
							aria-label={`Remove exit ${index + 1}`}
							onClick={() =>
								kit.patch({ exits: exits.filter((_, i) => i !== index) })
							}
						>
							<Trash />
						</Button>
					</div>
				);
			})}
			<Button
				variant="outline"
				size="xs"
				onClick={() => kit.patch({ exits: [...exits, { gx: 0, gy: 0 }] })}
			>
				<Plus /> Add an exit
			</Button>
		</>
	);
}

/** why: the kinds share most fields, so they sit in one mapped table: a new kind is a compile error until it has a form. */
const RENDERERS: { [K in Action["kind"]]: Renderer<K> } = {
	startNew: startNewFields,
	startNewShuttle: (kit) => (
		<>
			{startNewFields(kit)}
			{kit.refField(
				"Shuttle partner",
				kit.action.otherRef,
				(otherRef) => kit.patch({ otherRef }),
				true,
			)}
		</>
	),
	startNewService: fromRefFields,
	startFromSplit: fromRefFields,
	startShuttle: startShuttleFields,
	startFromShuttle: startFromShuttleFields,
	stop: stopFields,
	pass: (kit) => (
		<>
			{timeField(kit)}
			{kit.locationField(kit.action.location, (location) =>
				kit.patch({ location }),
			)}
		</>
	),
	changeDirection: timeField,
	frontSplit: splitFields,
	rearSplit: splitFields,
	joinedBy: joinFields,
	finishJoin: joinFields,
	changeDescription: (kit) => (
		<>
			{timeField(kit)}
			<TextField
				label="New description"
				value={kit.action.description}
				onCommit={(description) => kit.patch({ description })}
			/>
		</>
	),
	changeMaxSpeed: (kit) => (
		<>
			{timeField(kit)}
			<NumberField
				label="Maximum speed (km/h)"
				value={kit.action.maxSpeedKmh}
				min={1}
				onCommit={(maxSpeedKmh) => kit.patch({ maxSpeedKmh })}
			/>
		</>
	),
	finishNewService: nextRefFields,
	finishToShuttle: nextRefFields,
	finishShuttleRemainHere: shuttleRemainFields,
	finishShuttleNewService: shuttleHandoverFields,
	finishExit: exitFields,
	// why: a train staying put has no time to be late for and nowhere else to be, so there is nothing to set.
	finishRemainHere: () => (
		<p className="text-[10px] text-muted-foreground italic">
			The train stays where the last action left it, under the signaller.
		</p>
	),
};

export function ActionForm(props: ActionFormProps) {
	return renderActionForm(props.action, props);
}

function renderActionForm<K extends Action["kind"]>(
	action: ActionOf<K>,
	{
		onChange,
		locations,
		otherRefs,
		selfRef,
		onPick,
		pendingPick,
	}: ActionFormProps,
) {
	const picking = (field: PendingCellPick["field"], exitIndex?: number) =>
		pendingPick?.field === field &&
		(field !== "exit" || pendingPick.exitIndex === exitIndex);
	const partnerRefs =
		selfRef && !otherRefs.includes(selfRef)
			? [selfRef, ...otherRefs]
			: otherRefs;

	const kit: FieldKit<ActionOf<K>> = {
		action,
		patch: (changes) => onChange(applyPatch(action, changes)),
		refField: (label, value, commit, allowSelf = false) => (
			<ChoiceField
				label={label}
				value={value}
				options={allowSelf ? partnerRefs : otherRefs}
				onCommit={commit}
				emptyHint="No other services to refer to yet."
			/>
		),
		locationField: (value, commit) => (
			<ChoiceField
				label="Location"
				value={value}
				options={locations}
				onCommit={commit}
				emptyHint="This railway has no named platforms."
			/>
		),
		cellField: (label, field, value, commit, exitIndex) => (
			<CellField
				label={label}
				value={value}
				onCommit={commit}
				onPick={() => onPick(field, exitIndex)}
				picking={picking(field, exitIndex)}
			/>
		),
	};

	return (
		<>
			{RENDERERS[action.kind](kit)}
			{allowsWarning(action) ? (
				<CheckField
					label="Warn when this happens"
					checked={action.warning === true}
					onCommit={(warning) =>
						onChange(
							applyPatch<Action>(action, { warning: warning || undefined }),
						)
					}
				/>
			) : null}
		</>
	);
}
