import { ErrorBoundary } from "#/components/ErrorBoundary";
import { PanelCrash } from "#/components/PanelCrash";
import { useEditorHotkeys } from "#/hooks/useEditorHotkeys";
import { useOperateSession } from "#/hooks/useOperateSession";
import { useEditorStore } from "#/store/editor-store";
import { type AppMode, useModeStore } from "#/store/mode-store";
import { useTimetableStore } from "#/store/timetable-store";
import { AddPalette } from "./AddPalette";
import { AreaPanel } from "./AreaPanel";
import { CanvasCrash } from "./CanvasCrash";
import { ElementPanel } from "./ElementPanel";
import { ExitInfoTooltip } from "./ExitInfoTooltip";
import { FailureInfoTooltip } from "./FailureInfoTooltip";
import { ImportWarningsNotice } from "./ImportWarningsNotice";
import { ModeGateNotice } from "./ModeGateNotice";
import { ModeSwitcher } from "./ModeSwitcher";
import { NameElementDialog } from "./NameElementDialog";
import { AttentionLights } from "./operate/AttentionLights";
import { LockRouteDialog } from "./operate/LockRouteDialog";
import { OperatePanel } from "./operate/OperatePanel";
import { SimMessageDialog } from "./operate/SimMessageDialog";
import { TrainContextMenu } from "./operate/TrainContextMenu";
import { TrainDialogs } from "./operate/TrainDialogs";
import { WarningLines } from "./operate/WarningLines";
import { PaletteCrash, ToolbarCrash } from "./PanelFallbacks";
import { ReplaceWorkDialog } from "./ReplaceWorkDialog";
import { SavesDialog } from "./SavesDialog";
import { SectionEditPanel } from "./SectionEditPanel";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { CellPickNotice, SidePanel } from "./SidePanel";
import { SimCanvas } from "./SimCanvas";
import { StatusBar } from "./StatusBar";
import { TextInputDialog } from "./TextInputDialog";
import { TextToolPanel } from "./TextToolPanel";
import { Toolbar } from "./Toolbar";
import { TrackInfoTooltip } from "./TrackInfoTooltip";
import { TrainInfoTooltip } from "./TrainInfoTooltip";
import { TutorialCard } from "./TutorialCard";
import { TimetableEditor } from "./timetable/TimetableEditor";
import { WelcomeDialog } from "./WelcomeDialog";

function RailwayOverlays({ loadError }: { loadError: string | null }) {
	return (
		<>
			<ErrorBoundary
				name="The toolbar"
				fallback={(args) => <ToolbarCrash {...args} />}
			>
				<Toolbar />
			</ErrorBoundary>
			<ErrorBoundary
				name="The add palette"
				fallback={(args) => <PaletteCrash name="The add palette" {...args} />}
			>
				<AddPalette />
			</ErrorBoundary>
			<ErrorBoundary
				name="The text panel"
				fallback={(args) => <PaletteCrash name="The text panel" {...args} />}
			>
				<TextToolPanel />
			</ErrorBoundary>
			<ErrorBoundary
				name="The section panel"
				fallback={(args) => (
					<PanelCrash
						name="The section panel"
						{...args}
						className="absolute right-4 top-16 z-10 w-80 border shadow-sm"
					/>
				)}
			>
				<SectionEditPanel />
			</ErrorBoundary>
			<ErrorBoundary
				name="The element panel"
				fallback={(args) => (
					<PanelCrash
						name="The element panel"
						{...args}
						className="absolute right-4 top-16 z-10 w-80 border shadow-sm"
					/>
				)}
			>
				<ElementPanel />
			</ErrorBoundary>
			<ErrorBoundary
				name="The area panel"
				fallback={(args) => (
					<PanelCrash
						name="The area panel"
						{...args}
						className="absolute right-4 top-16 z-10 w-80 border shadow-sm"
					/>
				)}
			>
				<AreaPanel />
			</ErrorBoundary>
			{loadError ? (
				<div
					role="alert"
					className="absolute bottom-4 left-1/2 z-10 flex max-w-md -translate-x-1/2 items-start gap-2 rounded-xl border border-destructive/30 bg-background/95 px-3 py-1.5 text-xs text-destructive shadow-sm backdrop-blur-sm"
				>
					<span className="flex-1">{loadError}</span>
					<button
						type="button"
						className="underline"
						onClick={() => useTimetableStore.getState().setLoadError(null)}
					>
						Dismiss
					</button>
				</div>
			) : null}
		</>
	);
}

function ModeSidePanel({ mode }: { mode: AppMode }) {
	if (mode === "timetable") {
		return (
			<SidePanel key={mode} panel={mode}>
				<ErrorBoundary
					name="The timetable editor"
					fallback={(args) => (
						<PanelCrash name="The timetable editor" {...args} />
					)}
				>
					<TimetableEditor />
				</ErrorBoundary>
			</SidePanel>
		);
	}
	if (mode === "operate") {
		return (
			<>
				<SidePanel key={mode} panel={mode}>
					<ErrorBoundary
						name="The operate panel"
						fallback={(args) => (
							<PanelCrash name="The operate panel" {...args} />
						)}
					>
						<OperatePanel />
					</ErrorBoundary>
				</SidePanel>
				{/* why: the menu and dialogs only appear on demand, and leaving operate mode remounts them, so a crash has nothing to show. */}
				<ErrorBoundary name="The train menu" fallback={() => null}>
					<TrainContextMenu />
					<TrainDialogs />
					<LockRouteDialog />
				</ErrorBoundary>
				<ErrorBoundary
					name="The message"
					fallback={(args) => <PanelCrash name="The message" {...args} />}
				>
					<SimMessageDialog />
				</ErrorBoundary>
			</>
		);
	}
	return null;
}

/** why: railway tools stay off screen outside railway mode, where the map is a read-only backdrop. */
export function SimLayout() {
	useEditorHotkeys();
	useOperateSession();
	const pendingNameTarget = useEditorStore((s) => s.pendingNameTarget);
	const setPendingNameTarget = useEditorStore((s) => s.setPendingNameTarget);
	const pendingText = useEditorStore((s) => s.pendingText);
	const setPendingText = useEditorStore((s) => s.setPendingText);
	const mode = useModeStore((s) => s.mode);
	const loadError = useTimetableStore((s) => s.loadError);

	return (
		<div className="h-dvh w-full grid grid-rows-[1fr_auto]">
			<div className="relative flex min-h-0">
				<div className="relative min-w-0 flex-1 overflow-hidden">
					<ErrorBoundary
						name="The canvas"
						fallback={(args) => <CanvasCrash {...args} />}
					>
						<SimCanvas />
					</ErrorBoundary>
					<ErrorBoundary
						name="The mode switcher"
						fallback={(args) => (
							<PanelCrash
								name="The mode switcher"
								{...args}
								className="absolute left-1/2 top-4 z-10 -translate-x-1/2 rounded-xl border shadow-sm"
							/>
						)}
					>
						<ModeSwitcher />
					</ErrorBoundary>
					<div className="pointer-events-none absolute left-1/2 top-16 z-10 flex w-full max-w-md -translate-x-1/2 flex-col items-center gap-2 px-4">
						<ErrorBoundary name="The mode notice" fallback={() => null}>
							<ModeGateNotice />
						</ErrorBoundary>
						<ErrorBoundary name="The import notice" fallback={() => null}>
							<ImportWarningsNotice />
						</ErrorBoundary>
						<CellPickNotice />
						{mode === "operate" ? (
							<ErrorBoundary name="The warnings" fallback={() => null}>
								<WarningLines />
							</ErrorBoundary>
						) : null}
					</div>
					<ErrorBoundary name="The tutorial" fallback={() => null}>
						<TutorialCard />
					</ErrorBoundary>
					{mode === "railway" ? (
						<RailwayOverlays loadError={loadError} />
					) : null}
					{mode === "operate" ? (
						<ErrorBoundary name="The warning lights" fallback={() => null}>
							<AttentionLights />
						</ErrorBoundary>
					) : null}
					<ErrorBoundary name="The dialogs" fallback={() => null}>
						<NameElementDialog
							open={pendingNameTarget !== null}
							onOpenChange={(open) => {
								if (!open) setPendingNameTarget(null);
							}}
						/>
						<TextInputDialog
							open={pendingText !== null}
							onOpenChange={(open) => {
								if (!open) setPendingText(null);
							}}
						/>
						<ShortcutsDialog />
						<WelcomeDialog />
						<SavesDialog />
						<ReplaceWorkDialog />
						<TrackInfoTooltip />
						<TrainInfoTooltip />
						<ExitInfoTooltip />
						<FailureInfoTooltip />
					</ErrorBoundary>
				</div>
				<ModeSidePanel mode={mode} />
			</div>
			<ErrorBoundary
				name="The status bar"
				fallback={(args) => (
					<PanelCrash
						name="The status bar"
						{...args}
						className="h-7 flex-row items-center justify-between gap-3 overflow-hidden border-t border-border px-3 py-0 text-[11px]"
					/>
				)}
			>
				<StatusBar />
			</ErrorBoundary>
		</div>
	);
}
