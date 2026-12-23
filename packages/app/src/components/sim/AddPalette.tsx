import { type AddKind, useEditorStore } from "#/store/editor-store";
import { PieceList } from "./PieceList";

/** why: the palette is laid out this far right of the toolbar, and its crash card must use the same offset so the two never overlap. */
export const PALETTE_OFFSET_FROM_TOOLBAR_PX = 56;

export function AddPalette() {
	const tool = useEditorStore((s) => s.tool);
	const selectedKind = useEditorStore((s) => s.selectedKind);
	const selectedSubtype = useEditorStore((s) => s.selectedSubtype);
	const selectedAspect = useEditorStore((s) => s.selectedAspect);
	const selectKind = useEditorStore((s) => s.selectKind);
	const selectSubtype = useEditorStore((s) => s.selectSubtype);
	const setAspect = useEditorStore((s) => s.setAspect);
	const setTool = useEditorStore((s) => s.setTool);
	const toolbarPos = useEditorStore((s) => s.toolbarPos);

	if (tool !== "add") return null;

	const choosePiece = (kind: AddKind, subtype: string) => {
		// why: selecting a kind resets the aspect, which must survive choosing a signal.
		if (kind !== selectedKind) selectKind(kind);
		selectSubtype(subtype);
	};

	return (
		<div
			className="absolute z-10 max-h-[75vh] min-w-[220px] overflow-y-auto rounded-xl border bg-background/95 p-3 shadow-sm backdrop-blur-sm"
			style={{
				left: toolbarPos.x + PALETTE_OFFSET_FROM_TOOLBAR_PX,
				top: toolbarPos.y,
			}}
		>
			<PieceList
				title="Add"
				kind={selectedKind}
				selectedSubtype={selectedSubtype}
				aspect={selectedAspect}
				onKindChange={selectKind}
				onPieceChosen={choosePiece}
				onAspectChange={setAspect}
				onClose={() => setTool("select")}
			/>
		</div>
	);
}
