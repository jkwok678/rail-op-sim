import { ErrorBoundary } from "#/components/ErrorBoundary";
import { useAutoSave } from "#/hooks/useAutoSave";
import { usePixiApp } from "#/hooks/usePixiApp";
import { useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { CanvasState } from "./CanvasState";
import { PanControls } from "./PanControls";
import { ZoomSlider } from "./ZoomSlider";

function CanvasOverlayState({
	status,
	error,
	showEmpty,
}: {
	status: ReturnType<typeof usePixiApp>["status"];
	error: string | null;
	showEmpty: boolean;
}) {
	if (status === "loading") return <CanvasState variant="loading" />;
	if (status === "error")
		return <CanvasState variant="error" message={error} />;
	return showEmpty ? <CanvasState variant="empty" /> : null;
}

/** why: unmounting this destroys the placement controller and the railway with it, so a control crash must not take it down. */
export function SimCanvas() {
	const { containerRef, viewportRef, status, error } = usePixiApp();
	useAutoSave(status === "ready");
	const railwayMode = useModeStore((s) => s.mode === "railway");
	const isEmpty = useEditorStore((s) => (s.trackStatus?.total ?? 0) === 0);

	return (
		// why: `isolate` keeps the pan and zoom controls under a side panel lying over the map.
		<div className="isolate size-full relative overflow-hidden bg-background">
			<div ref={containerRef} className="absolute inset-0" />
			<ErrorBoundary name="Pan controls" fallback={() => null}>
				<PanControls viewportRef={viewportRef} />
			</ErrorBoundary>
			<ErrorBoundary name="Zoom slider" fallback={() => null}>
				<ZoomSlider viewportRef={viewportRef} />
			</ErrorBoundary>
			<CanvasOverlayState
				status={status}
				error={error}
				showEmpty={railwayMode && isEmpty}
			/>
		</div>
	);
}
