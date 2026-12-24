import { Archive, House, Keyboard, Moon, Sun } from "@phosphor-icons/react";
import { type Cell, formatSimTime } from "@rail-op-sim/shared";
import { useState } from "react";
import { Button } from "#/components/ui/button";
import { useTheme } from "#/hooks/useTheme";
import { describeConnectivity } from "#/lib/connectivity";
import { runLabel, speedLabel } from "#/lib/operateText";
import { showSaves } from "#/lib/savesActions";
import { showCellCloseUp } from "#/lib/showOnMap";
import { nextIssue } from "#/lib/trackProblems";
import { useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { useWelcomeStore } from "#/store/welcome-store";
import { NewDocumentControl } from "./NewDocumentControl";
import { RailosExportControl } from "./RailosExportControl";
import { RailosImportControl } from "./RailosImportControl";
import { SaveImageControl } from "./SaveImageControl";
import { SaveLoadControls } from "./SaveLoadControls";
import { SettingsMenu } from "./SettingsMenu";
import { TimetableExportControl } from "./TimetableExportControl";

const THEME_SWITCH = {
	light: { label: "Switch to dark mode", Icon: Moon },
	dark: { label: "Switch to light mode", Icon: Sun },
};

export function StatusBar() {
	const { theme, toggle } = useTheme();
	const tool = useEditorStore((s) => s.tool);
	const directionHint = useEditorStore((s) => s.directionHint);
	const toggleShortcuts = useEditorStore((s) => s.toggleShortcuts);
	const autosave = useEditorStore((s) => s.autosave);
	const operating = useModeStore((s) => s.mode === "operate");
	const showWelcome = useWelcomeStore((s) => s.show);

	const themeSwitch = THEME_SWITCH[theme];

	return (
		<footer className="h-7 border-t border-border bg-muted/30 flex items-center justify-between px-3 text-[11px] text-muted-foreground select-none">
			<span className="inline-flex items-center gap-1.5">
				<TrackState />
				{tool === "direction" && directionHint ? (
					<span className="text-amber-600 dark:text-amber-400">
						· {directionHint}
					</span>
				) : null}
				{operating ? <OperateClock /> : null}
			</span>
			<div className="flex items-center gap-1">
				<AutosaveStatus autosave={autosave} />
				<Button
					variant="ghost"
					size="icon-xs"
					onClick={showWelcome}
					aria-label="Home"
					title="Home"
				>
					<House />
				</Button>
				<Button
					variant="ghost"
					size="icon-xs"
					onClick={() => void showSaves()}
					aria-label="Saves"
					title="Saves"
				>
					<Archive />
				</Button>
				<Button
					variant="ghost"
					size="icon-xs"
					onClick={toggleShortcuts}
					aria-label="Keyboard shortcuts"
					title="Keyboard shortcuts (?)"
				>
					<Keyboard />
				</Button>
				<NewDocumentControl />
				<SaveLoadControls />
				<SaveImageControl />
				<RailosExportControl />
				<TimetableExportControl />
				<RailosImportControl />
				<SettingsMenu />
				<Button
					variant="ghost"
					size="icon-xs"
					onClick={toggle}
					aria-label={themeSwitch.label}
				>
					<themeSwitch.Icon />
				</Button>
			</div>
		</footer>
	);
}

/** why: the footer reads the store's plain summary, not Pixi, so it can render on the server. */
function TrackState() {
	const trackStatus = useEditorStore((s) => s.trackStatus);
	const [shown, setShown] = useState<Cell | null>(null);
	const { label, color } = describeConnectivity(trackStatus, shown);
	const next = nextIssue(trackStatus?.issues ?? [], shown);
	const pill = (
		<>
			<span className={`size-1.5 rounded-full ${color}`} />
			{label}
		</>
	);
	if (!next) return pill;
	return (
		<button
			type="button"
			title="Show the next problem on the map"
			className="inline-flex items-center gap-1.5 rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
			onClick={() => {
				showCellCloseUp(next);
				setShown(next);
			}}
		>
			{pill}
		</button>
	);
}

function OperateClock() {
	const view = useOperateStore((s) => s.view);
	if (!view) return null;
	return (
		<span role="timer" aria-label="Operating clock" className="tabular-nums">
			· {formatSimTime(view.time, true)} {speedLabel(view.speed)} —{" "}
			{runLabel(view.run)}
		</span>
	);
}

function AutosaveStatus({
	autosave,
}: {
	autosave: { lastSavedAt: number | null; error: boolean };
}) {
	if (autosave.error) {
		return (
			<span role="status" className="text-amber-600 dark:text-amber-400">
				Autosave failed
			</span>
		);
	}
	if (autosave.lastSavedAt === null) return null;
	const time = new Date(autosave.lastSavedAt).toLocaleTimeString([], {
		hour: "2-digit",
		minute: "2-digit",
	});
	return (
		<span role="status" className="tabular-nums">
			Saved {time}
		</span>
	);
}
