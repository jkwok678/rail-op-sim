import {
	isInArea,
	type MapArea,
	SignalAspect,
	type SignalAspectValue,
	TURNS,
	type Turn,
} from "@rail-op-sim/shared";
import { type ReactNode, useState } from "react";
import { Button } from "#/components/ui/button";
import { KbdGroup } from "#/components/ui/kbd";
import { placement } from "#/editor/placement";
import { plural } from "#/lib/plural";
import { type ShortcutId, shortcutKeys } from "#/lib/shortcuts";
import {
	type AddKind,
	type HeldPieceInfo,
	useEditorStore,
} from "#/store/editor-store";
import { AreaTrackForm } from "./AreaTrackForm";
import { PieceList } from "./PieceList";

function countTrackIn(area: MapArea): number {
	let count = 0;
	placement.current?.map.forEachTrack((track) => {
		if (isInArea(area, track.getLocationX(), track.getLocationY())) count++;
	});
	return count;
}

function FillList({ onClose }: { onClose: () => void }) {
	const [kind, setKind] = useState<AddKind | null>(null);
	const [aspect, setAspect] = useState<SignalAspectValue>(
		SignalAspect.FOUR_ASPECT,
	);
	const [nothingPlaced, setNothingPlaced] = useState(false);

	const fill = (chosen: AddKind, subtype: string) => {
		const placed = placement.current?.fillSelection({
			kind: chosen,
			subtype,
			aspect,
		});
		setNothingPlaced(!placed);
	};

	return (
		<div className="mt-3 border-t border-border pt-3">
			{nothingPlaced && (
				<div role="alert" className="mb-2 text-destructive">
					There is no room for that piece in this area.
				</div>
			)}
			<div className="max-h-[50vh] overflow-y-auto">
				<PieceList
					title="Fill with"
					kind={kind}
					selectedSubtype={null}
					aspect={aspect}
					without="levelCrossing"
					onKindChange={setKind}
					onPieceChosen={fill}
					onAspectChange={setAspect}
					onClose={onClose}
				/>
			</div>
		</div>
	);
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
	return (
		<section
			aria-label={title}
			// why: the panel opens while the area is still being dragged, and must not take the pointer from the map.
			className="absolute right-4 top-16 z-10 max-h-[calc(100%-5rem)] w-80 overflow-y-auto rounded-none border border-border bg-background/95 p-3 shadow-sm backdrop-blur-sm text-xs [body:has(canvas:active)_&]:pointer-events-none"
		>
			<div className="font-medium mb-2">{title}</div>
			{children}
		</section>
	);
}

function ActionButton({
	label,
	shortcut,
	variant = "outline",
	onClick,
}: {
	label: string;
	shortcut: ShortcutId;
	variant?: "outline" | "destructive";
	onClick: () => void;
}) {
	return (
		<Button variant={variant} size="xs" onClick={onClick}>
			{label}
			<KbdGroup className="ml-1" keys={shortcutKeys(shortcut)} />
		</Button>
	);
}

const TURN_LABELS: Record<Turn, string> = {
	mirror: "Mirror",
	flip: "Flip",
	left: "Rotate left",
	right: "Rotate right",
	half: "Rotate 180°",
};

function TurnButtons() {
	return (
		<div className="flex flex-wrap gap-1.5 mt-3">
			{TURNS.map((turn) => (
				<Button
					key={turn}
					variant="outline"
					size="xs"
					onClick={() => placement.current?.turnSelection(turn)}
				>
					{TURN_LABELS[turn]}
				</Button>
			))}
		</div>
	);
}

function HeldPiecePanel({ held }: { held: HeldPieceInfo }) {
	const { moving, width, height, replaced } = held;
	return (
		<Panel title={moving ? "Moving an area" : "Placing a copy"}>
			<div className="text-muted-foreground space-y-0.5">
				<div>{`${width} × ${height} cells`}</div>
				<div className={replaced > 0 ? "text-destructive" : undefined}>
					{`${plural(replaced, "piece")} will be replaced`}
				</div>
			</div>
			<TurnButtons />
			<p className="mt-3">Click the map to place it. Press Escape to cancel.</p>
		</Panel>
	);
}

export function AreaPanel() {
	const held = useEditorStore((s) => s.heldPiece);
	const area = useEditorStore((s) => s.selectedArea);
	// why: React cannot see the map change, but every change to it reaches the store, which runs this selector again.
	const trackCount = useEditorStore((s) =>
		s.selectedArea ? countTrackIn(s.selectedArea) : 0,
	);
	const [areaToFill, setAreaToFill] = useState<MapArea | null>(null);
	if (held) return <HeldPiecePanel held={held} />;
	if (!area) return null;
	// why: compared with the area it was opened for, so drawing another area closes the list.
	const filling = areaToFill === area;

	return (
		<Panel title="Selected area">
			<div className="text-muted-foreground mb-2 space-y-0.5">
				<div>
					{`${area.right - area.left + 1} × ${area.top - area.bottom + 1} cells`}
				</div>
				<div>{plural(trackCount, "track piece")}</div>
			</div>
			<div className="flex flex-wrap gap-1.5 mt-3">
				<ActionButton
					label="Cut"
					shortcut="cut"
					onClick={() => placement.current?.cutSelection()}
				/>
				<ActionButton
					label="Copy"
					shortcut="copy"
					onClick={() => placement.current?.copySelection()}
				/>
				<Button
					variant="outline"
					size="xs"
					aria-expanded={filling}
					onClick={() => setAreaToFill(filling ? null : area)}
				>
					Fill
				</Button>
				<ActionButton
					label="Delete"
					shortcut="deleteElement"
					variant="destructive"
					onClick={() => placement.current?.deleteSelection()}
				/>
			</div>
			<TurnButtons />
			{/* why: one at a time, so the panel stays short enough for a small screen. */}
			{filling ? (
				<FillList onClose={() => setAreaToFill(null)} />
			) : (
				<AreaTrackForm area={area} />
			)}
		</Panel>
	);
}
