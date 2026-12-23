import { Check, GearSix } from "@phosphor-icons/react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { Button } from "#/components/ui/button";
import { KbdGroup } from "#/components/ui/kbd";
import { Separator } from "#/components/ui/separator";
import type { MapFileFormat } from "#/lib/mapFile";
import { type ShortcutId, shortcutKeys } from "#/lib/shortcuts";
import { useEditorStore } from "#/store/editor-store";

const SAVE_FORMATS: { format: MapFileFormat; label: string }[] = [
	{ format: "json", label: "JSON" },
	{ format: "yaml", label: "YAML" },
];

function SettingToggle({
	label,
	checked,
	onToggle,
	shortcut,
}: {
	label: string;
	checked: boolean;
	onToggle: () => void;
	shortcut?: ShortcutId;
}) {
	return (
		<button
			type="button"
			role="menuitemcheckbox"
			aria-checked={checked}
			onClick={onToggle}
			className="flex w-full items-center justify-between gap-2 px-2 py-1.5 hover:bg-muted hover:text-foreground"
		>
			{shortcut ? (
				<span className="inline-flex items-center gap-1.5">
					{label}
					<KbdGroup keys={shortcutKeys(shortcut)} />
				</span>
			) : (
				<span>{label}</span>
			)}
			<span className="flex size-4 items-center justify-center border border-border [&_svg]:size-3">
				{checked ? <Check weight="bold" /> : null}
			</span>
		</button>
	);
}

export function SettingsMenu() {
	const showTrackInfo = useEditorStore((s) => s.showTrackInfo);
	const toggleShowTrackInfo = useEditorStore((s) => s.toggleShowTrackInfo);
	const showTrainInfo = useEditorStore((s) => s.showTrainInfo);
	const toggleShowTrainInfo = useEditorStore((s) => s.toggleShowTrainInfo);
	const showTrainTimetable = useEditorStore((s) => s.showTrainTimetable);
	const toggleShowTrainTimetable = useEditorStore(
		(s) => s.toggleShowTrainTimetable,
	);
	const showLongServiceRefs = useEditorStore((s) => s.showLongServiceRefs);
	const toggleShowLongServiceRefs = useEditorStore(
		(s) => s.toggleShowLongServiceRefs,
	);
	const showGrid = useEditorStore((s) => s.showGrid);
	const toggleShowGrid = useEditorStore((s) => s.toggleShowGrid);
	const signalsOnRight = useEditorStore((s) => s.signalsOnRight);
	const toggleSignalsOnRight = useEditorStore((s) => s.toggleSignalsOnRight);
	const warningSound = useEditorStore((s) => s.warningSound);
	const toggleWarningSound = useEditorStore((s) => s.toggleWarningSound);
	const heatmapRedHigh = useEditorStore((s) => s.heatmapRedHigh);
	const toggleHeatmapRedHigh = useEditorStore((s) => s.toggleHeatmapRedHigh);
	const saveFormat = useEditorStore((s) => s.saveFormat);
	const setSaveFormat = useEditorStore((s) => s.setSaveFormat);

	return (
		<PopoverPrimitive.Root>
			<PopoverPrimitive.Trigger asChild>
				<Button variant="ghost" size="icon-xs" aria-label="Settings">
					<GearSix />
				</Button>
			</PopoverPrimitive.Trigger>
			<PopoverPrimitive.Portal>
				<PopoverPrimitive.Content
					// why: Escape must close this popover and stop, not also run the editor's Escape cascade.
					onEscapeKeyDown={(e) => e.stopPropagation()}
					side="top"
					align="end"
					sideOffset={4}
					className="z-50 w-56 origin-(--radix-popover-content-transform-origin) rounded-none bg-popover p-1 text-xs text-popover-foreground ring-1 ring-foreground/10 shadow-md duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
				>
					<SettingToggle
						label="Show track info"
						checked={showTrackInfo}
						onToggle={toggleShowTrackInfo}
						shortcut="toggleTrackInfo"
					/>
					<SettingToggle
						label="Show train info"
						checked={showTrainInfo}
						onToggle={toggleShowTrainInfo}
						shortcut="toggleTrainInfo"
					/>
					<SettingToggle
						label="Show train timetable"
						checked={showTrainTimetable}
						onToggle={toggleShowTrainTimetable}
						shortcut="toggleTrainTimetable"
					/>
					<SettingToggle
						label="Long service references"
						checked={showLongServiceRefs}
						onToggle={toggleShowLongServiceRefs}
					/>
					<SettingToggle
						label="Show grid"
						checked={showGrid}
						onToggle={toggleShowGrid}
						shortcut="toggleGrid"
					/>
					<SettingToggle
						label="Signals on the right"
						checked={signalsOnRight}
						onToggle={toggleSignalsOnRight}
					/>
					<SettingToggle
						label="Warning sound"
						checked={warningSound}
						onToggle={toggleWarningSound}
					/>
					<SettingToggle
						label="Heatmaps: red is high"
						checked={heatmapRedHigh}
						onToggle={toggleHeatmapRedHigh}
					/>
					<Separator className="my-1" />
					<div className="flex w-full items-center justify-between gap-2 px-2 py-1.5">
						<span id="save-format-label">Save format</span>
						<fieldset
							className="m-0 flex items-center gap-1 border-0 p-0"
							aria-labelledby="save-format-label"
						>
							{SAVE_FORMATS.map(({ format, label }) => (
								<button
									key={format}
									type="button"
									role="menuitemradio"
									aria-checked={saveFormat === format}
									onClick={() => setSaveFormat(format)}
									className={`px-1.5 py-0.5 ${
										saveFormat === format
											? "bg-muted text-foreground"
											: "text-muted-foreground hover:text-foreground"
									}`}
								>
									{label}
								</button>
							))}
						</fieldset>
					</div>
				</PopoverPrimitive.Content>
			</PopoverPrimitive.Portal>
		</PopoverPrimitive.Root>
	);
}
