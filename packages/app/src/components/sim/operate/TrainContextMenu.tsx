import {
	isOneOf,
	isWrecked,
	type SimCommand,
	type TrainView,
} from "@rail-op-sim/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { Separator } from "#/components/ui/separator";
import {
	type TrainDialogKind,
	type TrainMenuState,
	useOperateStore,
} from "#/store/operate-store";
import { simCommand } from "#/store/sim-bridge";

const TRAIN_MENU_ITEM_IDS = [
	"takeControl",
	"restoreTimetable",
	"moveForwards",
	"changeDirection",
	"passRed",
	"stepForward",
	"stop",
	"signallerJoin",
	"repairTrain",
	"skipActions",
	"becomeNewService",
	"setActionReminder",
	"setReminder",
	"removeTrain",
] as const;

export type TrainMenuItemId = (typeof TRAIN_MENU_ITEM_IDS)[number];

const DIRECT_COMMAND_IDS = [
	"takeControl",
	"restoreTimetable",
	"moveForwards",
	"changeDirection",
	"passRed",
	"stepForward",
	"stop",
	"signallerJoin",
	"repairTrain",
] as const satisfies readonly TrainMenuItemId[];

const DIALOG_IDS = [
	"skipActions",
	"becomeNewService",
	"setActionReminder",
	"setReminder",
	"removeTrain",
] as const satisfies readonly TrainDialogKind[];

type MenuCommandId = (typeof DIRECT_COMMAND_IDS)[number] | "removeTrain";

const menuCommand = {
	takeControl: (trainId: number) => ({ type: "takeControl", trainId }),
	restoreTimetable: (trainId: number) => ({
		type: "restoreTimetable",
		trainId,
	}),
	moveForwards: (trainId: number) => ({ type: "moveForwards", trainId }),
	changeDirection: (trainId: number) => ({
		type: "changeDirection",
		trainId,
	}),
	passRed: (trainId: number) => ({ type: "passRed", trainId }),
	stepForward: (trainId: number) => ({ type: "stepForward", trainId }),
	stop: (trainId: number) => ({ type: "stop", trainId }),
	signallerJoin: (trainId: number) => ({ type: "signallerJoin", trainId }),
	repairTrain: (trainId: number) => ({ type: "repairTrain", trainId }),
	removeTrain: (trainId: number) => ({ type: "removeTrain", trainId }),
} satisfies {
	[K in MenuCommandId]: (trainId: number) => Extract<SimCommand, { type: K }>;
};

function sendMenuCommand<K extends MenuCommandId>(
	type: K,
	trainId: number,
): void {
	void simCommand(menuCommand[type](trainId));
}

export interface TrainMenuItem {
	id: TrainMenuItemId;
	label: string;
	enabled: boolean;
	destructive?: boolean;
	group: 1 | 2 | 3;
}

const MENU_WIDTH = 224;
const DEFAULT_MENU_HEIGHT = 380;
const EDGE_MARGIN = 8;

const BLOCKED_WAITS = new Set(["signal", "train", "buffers", "power"]);

interface TrainMenuContext {
	train: TrainView;
	alive: boolean;
	stopped: boolean;
	controlled: boolean;
	timetableRowCount: number;
}

function controlMenuItems({
	train,
	alive,
	controlled,
}: TrainMenuContext): TrainMenuItem[] {
	return [
		{
			id: "takeControl",
			label: "Take Signaller Control",
			enabled: alive && !controlled,
			group: 1,
		},
		{
			id: "restoreTimetable",
			label: "Restore Timetable Control",
			enabled: alive && controlled && train.canRestoreTimetable,
			group: 1,
		},
	];
}

function movementMenuItems({
	train,
	alive,
	stopped,
	controlled,
}: TrainMenuContext): TrainMenuItem[] {
	const canMove = alive && controlled;
	const canStopAction = canMove && stopped;
	const waitingFor = train.status === "waiting" ? train.wait : null;
	const noPower = stopped && (train.failed || waitingFor === "power");
	const blocked =
		noPower || (train.wait !== null && BLOCKED_WAITS.has(train.wait));
	return [
		{
			id: "moveForwards",
			label: "Move Forwards",
			enabled: canMove && train.signallerMode !== "move" && !noPower,
			group: 2,
		},
		{
			id: "changeDirection",
			label: "Change Direction",
			enabled: canStopAction,
			group: 2,
		},
		{
			id: "passRed",
			label: "Pass Red Signal",
			enabled: canStopAction && waitingFor === "signal" && !noPower,
			group: 2,
		},
		{
			id: "stepForward",
			label: "Step Forward",
			enabled: canStopAction && !blocked,
			group: 2,
		},
		{
			id: "stop",
			label: "Stop",
			enabled: canMove && (train.signallerMode !== "stop" || !stopped),
			group: 2,
		},
		{
			id: "signallerJoin",
			label: "Signaller Join",
			enabled: canStopAction && train.trainAhead === true,
			group: 2,
		},
		...(train.failed && alive
			? [
					{
						id: "repairTrain",
						label: "Repair Failed Train",
						enabled: canStopAction,
						group: 2,
					} as const,
				]
			: []),
	];
}

function timetableMenuItems({
	train,
	alive,
	stopped,
	controlled,
	timetableRowCount,
}: TrainMenuContext): TrainMenuItem[] {
	const inTimetable = alive && !controlled;
	return [
		{
			id: "skipActions",
			label: "Skip Timetabled Actions…",
			enabled:
				inTimetable &&
				stopped &&
				!train.workingDone &&
				train.timetableIndex + 2 < timetableRowCount,
			group: 3,
		},
		{
			id: "becomeNewService",
			label: train.followOnServiceRef
				? `Become ${train.followOnServiceRef} Early…`
				: "Become New Service Early…",
			enabled: inTimetable && train.followOnServiceRef !== null,
			group: 3,
		},
		{
			id: "setActionReminder",
			label: "Set Reminder…",
			enabled:
				inTimetable &&
				!train.workingDone &&
				train.timetableIndex < timetableRowCount,
			group: 3,
		},
		{
			id: "setReminder",
			label: train.reminder ? "Edit Note…" : "Set Note…",
			enabled: true,
			group: 3,
		},
		{
			id: "removeTrain",
			label: "Remove Train",
			enabled: !alive || (controlled && stopped),
			destructive: true,
			group: 3,
		},
	];
}

export function trainMenuItems(
	train: TrainView,
	timetableRowCount: number,
): TrainMenuItem[] {
	const ctx: TrainMenuContext = {
		train,
		alive: !isWrecked(train),
		stopped: train.speedKmh < 0.01,
		controlled: train.signallerControl,
		timetableRowCount,
	};
	return [
		...controlMenuItems(ctx),
		...movementMenuItems(ctx),
		...timetableMenuItems(ctx),
	];
}

function clampMenuPosition(
	screenX: number,
	screenY: number,
	viewportWidth: number,
	viewportHeight: number,
	menuHeight = DEFAULT_MENU_HEIGHT,
): { left: number; top: number } {
	const left = Math.max(
		EDGE_MARGIN,
		Math.min(screenX, viewportWidth - MENU_WIDTH - EDGE_MARGIN),
	);
	const top = Math.max(
		EDGE_MARGIN,
		Math.min(screenY, viewportHeight - menuHeight - EDGE_MARGIN),
	);
	return { left, top };
}

function dispatchTrainMenuItem(
	id: TrainMenuItemId,
	train: TrainView,
	openTrainDialog: ReturnType<
		typeof useOperateStore.getState
	>["openTrainDialog"],
): void {
	if (isOneOf(DIRECT_COMMAND_IDS, id)) {
		sendMenuCommand(id, train.id);
		return;
	}
	if (id === "removeTrain" && isWrecked(train)) {
		sendMenuCommand(id, train.id);
		return;
	}
	if (isOneOf(DIALOG_IDS, id)) openTrainDialog(id, train.id);
}

export function TrainContextMenu() {
	const menu = useOperateStore((s) => s.trainMenu);
	if (!menu) return null;
	// why: a menu opened elsewhere without closing the last one is measured and focused afresh.
	const { trainId, screenX, screenY } = menu;
	return <OpenTrainMenu key={`${trainId} ${screenX} ${screenY}`} menu={menu} />;
}

/** why: apart, so that only an open menu follows the trains, which change ten times a second. */
function OpenTrainMenu({ menu }: { menu: TrainMenuState }) {
	const trains = useOperateStore((s) => s.view?.trains);
	const timetables = useOperateStore((s) => s.timetables);
	const closeTrainMenu = useOperateStore((s) => s.closeTrainMenu);
	const openTrainDialog = useOperateStore((s) => s.openTrainDialog);
	const ref = useRef<HTMLDivElement>(null);
	const [menuHeight, setMenuHeight] = useState(DEFAULT_MENU_HEIGHT);
	const positionMenu = useCallback((node: HTMLDivElement | null) => {
		ref.current = node;
		if (!node) return;
		const measured = node.offsetHeight;
		if (measured > 0) setMenuHeight(measured);
		node.focus();
	}, []);

	useEffect(() => {
		const onPointerDown = (e: PointerEvent) => {
			const target = e.target;
			if (
				ref.current &&
				!(target instanceof Node && ref.current.contains(target))
			) {
				closeTrainMenu();
			}
		};
		window.addEventListener("pointerdown", onPointerDown, true);
		return () => window.removeEventListener("pointerdown", onPointerDown, true);
	}, [closeTrainMenu]);

	const train = trains?.find((t) => t.id === menu.trainId);
	if (!train) return null;

	const rowCount = timetables[train.id]?.length ?? 0;
	const items = trainMenuItems(train, rowCount);
	const pos = clampMenuPosition(
		menu.screenX,
		menu.screenY,
		typeof window !== "undefined" ? window.innerWidth : 1280,
		typeof window !== "undefined" ? window.innerHeight : 800,
		menuHeight,
	);

	const runItem = (id: TrainMenuItemId) => {
		closeTrainMenu();
		dispatchTrainMenuItem(id, train, openTrainDialog);
	};

	const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
		if (e.key === "Escape") {
			e.preventDefault();
			closeTrainMenu();
			return;
		}
		if (
			e.key !== "ArrowDown" &&
			e.key !== "ArrowUp" &&
			e.key !== "Home" &&
			e.key !== "End"
		) {
			return;
		}
		const buttons = Array.from(
			ref.current?.querySelectorAll<HTMLButtonElement>(
				'button[role="menuitem"]:not(:disabled)',
			) ?? [],
		);
		if (buttons.length === 0) return;
		e.preventDefault();
		const active = document.activeElement;
		const activeIndex =
			active instanceof HTMLButtonElement ? buttons.indexOf(active) : -1;
		let nextIndex = 0;
		if (e.key === "ArrowDown") {
			nextIndex = activeIndex < 0 ? 0 : (activeIndex + 1) % buttons.length;
		} else if (e.key === "ArrowUp") {
			nextIndex =
				activeIndex < 0
					? buttons.length - 1
					: (activeIndex - 1 + buttons.length) % buttons.length;
		} else if (e.key === "End") {
			nextIndex = buttons.length - 1;
		}
		buttons[nextIndex]?.focus();
	};

	return (
		<div
			ref={positionMenu}
			tabIndex={-1}
			role="menu"
			aria-label={`Controls for ${train.headcode}`}
			data-testid="train-context-menu"
			className="fixed z-50 w-56 rounded-md border border-border bg-popover p-1 text-xs text-popover-foreground shadow-lg focus:outline-none"
			style={{ left: pos.left, top: pos.top }}
			onKeyDown={onMenuKeyDown}
			onContextMenu={(e) => e.preventDefault()}
		>
			<div className="flex items-center justify-between px-2 py-1 text-[11px] font-medium text-muted-foreground">
				<span className="font-mono text-foreground">{train.headcode}</span>
				{train.signallerControl ? (
					<span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-700 dark:text-amber-300">
						Signaller
					</span>
				) : (
					<span className="text-[10px]">Timetable</span>
				)}
			</div>
			<Separator className="my-1" />
			{items.map((item, idx) => {
				const prevGroup = items[idx - 1]?.group ?? item.group;
				return (
					<div key={item.id}>
						{item.group !== prevGroup ? <Separator className="my-1" /> : null}
						<button
							type="button"
							role="menuitem"
							disabled={!item.enabled}
							onClick={() => runItem(item.id)}
							className={`flex w-full items-center rounded-sm px-2 py-1.5 text-left transition-colors focus:outline-none focus-visible:bg-accent focus-visible:text-accent-foreground ${
								!item.enabled
									? "cursor-not-allowed text-muted-foreground/45"
									: item.destructive
										? "text-destructive hover:bg-destructive/10"
										: "hover:bg-accent hover:text-accent-foreground"
							}`}
						>
							{item.label}
						</button>
					</div>
				);
			})}
		</div>
	);
}
