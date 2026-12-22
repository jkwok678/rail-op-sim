import type { NamedElement } from "@rail-op-sim/shared";
import { useRef, useState } from "react";
import { TextPromptDialog } from "#/components/sim/TextPromptDialog";
import type { PlacementController } from "#/editor/PlacementController";
import { placement } from "#/editor/placement";
import { useChanged } from "#/hooks/useChanged";
import type { NameableKind } from "#/store/editor-store";
import { useEditorStore } from "#/store/editor-store";

interface NameElementDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
}

const KIND_TITLES: Record<NameableKind, string> = {
	namedLocation: "Name Location",
	concourse: "Name Concourse",
	platform: "Name Platform",
	bridgeUnderpass: "Name Bridge / Underpass",
};

function labelFor(
	pending: { gx: number; gy: number; kind: NameableKind } | null,
	map: NonNullable<PlacementController["map"]> | null,
): string {
	const element =
		pending && map
			? getElementAt(map, pending.gx, pending.gy, pending.kind)
			: null;
	return element?.getText()?.getReadableText() ?? "";
}

function getElementAt(
	map: NonNullable<PlacementController["map"]>,
	gx: number,
	gy: number,
	kind: NameableKind,
): NamedElement | null {
	switch (kind) {
		case "namedLocation":
			return map.getNamedLocationAt(gx, gy);
		case "concourse":
			return map.getConcourseAt(gx, gy);
		case "platform":
		case "bridgeUnderpass":
			return map.getTrackAt(gx, gy);
	}
}

export function NameElementDialog({
	open,
	onOpenChange,
}: NameElementDialogProps) {
	const pendingNameTarget = useEditorStore((s) => s.pendingNameTarget);
	const setPendingNameTarget = useEditorStore((s) => s.setPendingNameTarget);
	const controller = placement.current;
	const map = controller?.map ?? null;
	const [content, setContent] = useState(() =>
		labelFor(pendingNameTarget, map),
	);
	const targetChanged = useChanged(pendingNameTarget);
	const mapChanged = useChanged(map);
	if (targetChanged || mapChanged) {
		setContent(labelFor(pendingNameTarget, map));
	}

	// why: Radix re-dispatches the same confirm from Enter and the button, so this latch blocks the second run.
	const confirmingRef = useRef(false);

	const handleCancel = () => {
		setContent("");
		setPendingNameTarget(null);
		onOpenChange(false);
	};

	const handleConfirm = () => {
		if (confirmingRef.current) return;
		if (!pendingNameTarget || !map) return handleCancel();
		confirmingRef.current = true;
		try {
			controller?.nameElementAt(
				pendingNameTarget.gx,
				pendingNameTarget.gy,
				content.trim(),
				pendingNameTarget.kind,
			);
		} finally {
			// why: naming syncs Pixi layers and can throw, and the dialog must still close.
			handleCancel();
			confirmingRef.current = false;
		}
	};

	return (
		<TextPromptDialog
			open={open}
			onOpenChange={onOpenChange}
			title={
				pendingNameTarget ? KIND_TITLES[pendingNameTarget.kind] : "Name Element"
			}
			inputId="name-content"
			label="Label"
			placeholder="Enter name…"
			value={content}
			onValueChange={setContent}
			onConfirm={handleConfirm}
			onCancel={handleCancel}
		/>
	);
}
