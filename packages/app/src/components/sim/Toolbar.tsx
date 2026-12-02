import type { Icon } from "@phosphor-icons/react";
import {
	ArrowRight,
	ArrowUUpLeft,
	ArrowUUpRight,
	Cursor,
	DotsSixVertical,
	Eraser,
	Eye,
	EyeSlash,
	FlowArrow,
	Link,
	Plus,
	Ruler,
	TextT,
} from "@phosphor-icons/react";
import { useMemo, useRef } from "react";
import { Button } from "#/components/ui/button";
import { KbdGroup } from "#/components/ui/kbd";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "#/components/ui/tooltip";
import { PlacementController } from "#/editor/PlacementController";
import { useShortcutKeys } from "#/hooks/useShortcutDisplay";
import type { ShortcutId } from "#/lib/shortcuts";
import { type Tool, useEditorStore } from "#/store/editor-store";

const TOOLBAR_DRAG_VISIBLE_MARGIN_PX = 40;

const HISTORY_ACTIONS: {
	key: "undo" | "redo";
	label: string;
	Icon: Icon;
	shortcut: ShortcutId;
}[] = [
	{ key: "undo", label: "Undo", Icon: ArrowUUpLeft, shortcut: "undo" },
	{ key: "redo", label: "Redo", Icon: ArrowUUpRight, shortcut: "redo" },
];

const TOOLS: {
	tool: Tool;
	label: string;
	Icon: Icon;
	shortcut: ShortcutId;
}[] = [
	{ tool: "select", label: "Select", Icon: Cursor, shortcut: "toolSelect" },
	{
		tool: "add",
		label: "Add track or element",
		Icon: Plus,
		shortcut: "toolAdd",
	},
	{ tool: "text", label: "Add text", Icon: TextT, shortcut: "toolText" },
	{ tool: "link", label: "Link", Icon: Link, shortcut: "toolLink" },
	{
		tool: "section",
		label: "Set speed & length",
		Icon: Ruler,
		shortcut: "toolSection",
	},
	{
		tool: "direction",
		label: "Set direction",
		Icon: ArrowRight,
		shortcut: "toolDirection",
	},
];

/** why: the badge reads the shortcut registry, so a rebind moves it with the binding. */
function Tip({
	children,
	shortcut,
}: {
	children: React.ReactNode;
	shortcut?: ShortcutId | undefined;
}) {
	// why: hooks cannot be conditional, so the keys are resolved even when no badge is shown.
	const keys = useShortcutKeys(shortcut ?? "toolSelect");
	return (
		<TooltipContent side="right">
			<span>{children}</span>
			<KbdGroup keys={shortcut ? keys : []} />
		</TooltipContent>
	);
}

export function Toolbar() {
	const tool = useEditorStore((s) => s.tool);
	const setTool = useEditorStore((s) => s.setTool);
	const showLinkHighlights = useEditorStore((s) => s.showLinkHighlights);
	const toggleLinkHighlights = useEditorStore((s) => s.toggleLinkHighlights);
	const directionMode = useEditorStore((s) => s.directionMode);
	const setDirectionMode = useEditorStore((s) => s.setDirectionMode);
	const showDirections = useEditorStore((s) => s.showDirections);
	const toggleShowDirections = useEditorStore((s) => s.toggleShowDirections);
	const trackStatus = useEditorStore((s) => s.trackStatus);
	const canUndo = useEditorStore((s) => s.canUndo);
	const canRedo = useEditorStore((s) => s.canRedo);
	const undoLabel = useEditorStore((s) => s.undoLabel);
	const redoLabel = useEditorStore((s) => s.redoLabel);
	const pos = useEditorStore((s) => s.toolbarPos);
	const setPos = useEditorStore((s) => s.setToolbarPos);

	const railwayConnected = trackStatus?.connected ?? false;

	// why: the tooltip names the fault blocking the direction tool, not merely that one exists.
	const incompleteReason = useMemo(() => {
		if (!trackStatus || trackStatus.total === 0) {
			return "Set direction — place some track first";
		}
		const { dangling, unpairedLinked, firstIssue } = trackStatus;
		const where = firstIssue
			? ` (first at ${firstIssue.gx}, ${firstIssue.gy})`
			: "";
		if (dangling > 0) {
			return `Set direction — ${dangling} ${dangling === 1 ? "track has" : "tracks have"} an open end${where}`;
		}
		if (unpairedLinked > 0) {
			return `Set direction — ${unpairedLinked} unpaired ${unpairedLinked === 1 ? "portal" : "portals"}${where}`;
		}
		return "Set direction — join the tracks first";
	}, [trackStatus]);

	// why: the pointer-to-corner offset is captured at drag start so the toolbar does not jump under the cursor.
	const dragOffset = useRef<{ dx: number; dy: number } | null>(null);

	const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
		e.preventDefault();
		dragOffset.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
		e.currentTarget.setPointerCapture(e.pointerId);
	};

	const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
		const offset = dragOffset.current;
		if (!offset) return;
		// why: a margin of the toolbar stays on screen so a drag cannot lose it off the viewport.
		const x = Math.max(
			0,
			Math.min(
				e.clientX - offset.dx,
				window.innerWidth - TOOLBAR_DRAG_VISIBLE_MARGIN_PX,
			),
		);
		const y = Math.max(
			0,
			Math.min(
				e.clientY - offset.dy,
				window.innerHeight - TOOLBAR_DRAG_VISIBLE_MARGIN_PX,
			),
		);
		setPos({ x, y });
	};

	const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
		dragOffset.current = null;
		e.currentTarget.releasePointerCapture(e.pointerId);
	};

	return (
		<div
			className="absolute z-10 flex flex-col gap-1 rounded-xl border bg-background/95 p-1 shadow-sm backdrop-blur-sm"
			style={{ left: pos.x, top: pos.y }}
		>
			<button
				type="button"
				aria-label="Move toolbar"
				onPointerDown={handlePointerDown}
				onPointerMove={handlePointerMove}
				onPointerUp={handlePointerUp}
				className="flex touch-none cursor-grab items-center justify-center rounded-md py-0.5 text-muted-foreground hover:text-foreground active:cursor-grabbing"
			>
				<DotsSixVertical size={16} weight="bold" />
			</button>
			{TOOLS.map(({ tool: t, label, Icon, shortcut }) => {
				// why: a disabled button swallows pointer events, so a focusable span keeps the tooltip that explains the fault.
				const disabled = t === "direction" && !railwayConnected;
				const tooltip = disabled ? incompleteReason : label;
				const button = (
					<Button
						variant={tool === t ? "secondary" : "ghost"}
						size="icon"
						aria-label={label}
						aria-pressed={tool === t}
						disabled={disabled}
						onClick={() => setTool(t)}
					>
						<Icon size={18} />
					</Button>
				);
				return (
					<Tooltip key={t}>
						<TooltipTrigger asChild>
							{disabled ? <span tabIndex={-1}>{button}</span> : button}
						</TooltipTrigger>
						{/* why: while the tool is blocked the tooltip explains the fault, and the shortcut is blocked too. */}
						<Tip shortcut={disabled ? undefined : shortcut}>{tooltip}</Tip>
					</Tooltip>
				);
			})}
			{/* why: erase belongs to the direction tool, so the same two clicks can clear the route they would have set. */}
			{tool === "direction" && (
				<Tooltip>
					<TooltipTrigger asChild>
						<Button
							variant={directionMode === "erase" ? "destructive" : "ghost"}
							size="icon"
							aria-label="Erase directions"
							aria-pressed={directionMode === "erase"}
							onClick={() =>
								setDirectionMode(directionMode === "erase" ? "set" : "erase")
							}
						>
							<Eraser size={18} />
						</Button>
					</TooltipTrigger>
					<Tip shortcut="toggleEraseMode">
						{directionMode === "erase"
							? "Erasing directions — click two tracks to clear the route between them"
							: "Erase directions — retrace a route to remove it"}
					</Tip>
				</Tooltip>
			)}
			<div className="mx-1 border-t" />
			{HISTORY_ACTIONS.map(({ key, label, Icon, shortcut }) => {
				const disabled = key === "undo" ? !canUndo : !canRedo;
				const action = key === "undo" ? undoLabel : redoLabel;
				// why: the tip names the step being reversed, not only that undo or redo is available.
				const tip = disabled
					? `Nothing to ${label.toLowerCase()}`
					: action
						? `${label} ${action.charAt(0).toLowerCase()}${action.slice(1)}`
						: label;
				const button = (
					<Button
						variant="ghost"
						size="icon"
						aria-label={label}
						disabled={disabled}
						onClick={() =>
							key === "undo"
								? PlacementController.instance?.undo()
								: PlacementController.instance?.redo()
						}
					>
						<Icon size={18} />
					</Button>
				);
				return (
					<Tooltip key={key}>
						{/* why: a disabled button swallows pointer events, so the tooltip needs a wrapper to fire. */}
						<TooltipTrigger asChild>
							{disabled ? <span tabIndex={-1}>{button}</span> : button}
						</TooltipTrigger>
						<Tip shortcut={disabled ? undefined : shortcut}>{tip}</Tip>
					</Tooltip>
				);
			})}
			<div className="mx-1 border-t" />
			<Tooltip>
				<TooltipTrigger asChild>
					<Button
						variant={showLinkHighlights ? "secondary" : "ghost"}
						size="icon"
						aria-label={
							showLinkHighlights
								? "Hide link highlights"
								: "Show link highlights"
						}
						aria-pressed={showLinkHighlights}
						onClick={toggleLinkHighlights}
					>
						{showLinkHighlights ? <Eye size={18} /> : <EyeSlash size={18} />}
					</Button>
				</TooltipTrigger>
				<Tip shortcut="toggleLinkHighlights">
					{showLinkHighlights ? "Hide link highlights" : "Show link highlights"}
				</Tip>
			</Tooltip>
			<Tooltip>
				<TooltipTrigger asChild>
					<Button
						variant={showDirections ? "secondary" : "ghost"}
						size="icon"
						aria-label={
							showDirections ? "Hide direction arrows" : "Show direction arrows"
						}
						aria-pressed={showDirections}
						onClick={toggleShowDirections}
					>
						{/* why: a different glyph from the link-highlight eye, so the two toggles are distinct without the tooltip. */}
						<FlowArrow size={18} />
					</Button>
				</TooltipTrigger>
				<Tip shortcut="toggleDirections">
					{showDirections ? "Hide direction arrows" : "Show direction arrows"}
				</Tip>
			</Tooltip>
		</div>
	);
}
