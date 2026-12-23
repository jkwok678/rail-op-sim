import { PanelCrash } from "#/components/PanelCrash";
import { useEditorStore } from "#/store/editor-store";
import { PALETTE_OFFSET_FROM_TOOLBAR_PX } from "./AddPalette";

export function ToolbarCrash({
	error,
	reset,
}: {
	error: Error;
	reset: () => void;
}) {
	const pos = useEditorStore((s) => s.toolbarPos);
	return (
		<PanelCrash
			compact
			name="The toolbar"
			error={error}
			reset={reset}
			className="absolute z-10 w-12 rounded-xl border shadow-sm"
			style={{ left: pos.x, top: pos.y }}
		/>
	);
}

export function PaletteCrash({
	name,
	error,
	reset,
}: {
	name: string;
	error: Error;
	reset: () => void;
}) {
	const pos = useEditorStore((s) => s.toolbarPos);
	return (
		<PanelCrash
			name={name}
			error={error}
			reset={reset}
			className="absolute z-10 w-[220px] rounded-xl border shadow-sm"
			style={{ left: pos.x + PALETTE_OFFSET_FROM_TOOLBAR_PX, top: pos.y }}
		/>
	);
}
