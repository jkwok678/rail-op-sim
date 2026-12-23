import { Check, GearSix } from "@phosphor-icons/react";
import { Popover as PopoverPrimitive } from "radix-ui";
import { Button } from "#/components/ui/button";
import { KbdGroup } from "#/components/ui/kbd";
import { Separator } from "#/components/ui/separator";
import type { MapFileFormat } from "#/lib/mapFile";
import { type ShortcutId, shortcutKeys } from "#/lib/shortcuts";
import { type EditorState, useEditorStore } from "#/store/editor-store";

const SAVE_FORMATS: { format: MapFileFormat; label: string }[] = [
	{ format: "json", label: "JSON" },
	{ format: "yaml", label: "YAML" },
];

interface Setting {
	label: string;
	isOn: (state: EditorState) => boolean;
	toggle: (state: EditorState) => () => void;
	shortcut?: ShortcutId;
}

const SETTINGS: readonly Setting[] = [
	{
		label: "Show track info",
		isOn: (s) => s.showTrackInfo,
		toggle: (s) => s.toggleShowTrackInfo,
		shortcut: "toggleTrackInfo",
	},
	{
		label: "Show train info",
		isOn: (s) => s.showTrainInfo,
		toggle: (s) => s.toggleShowTrainInfo,
		shortcut: "toggleTrainInfo",
	},
	{
		label: "Show train timetable",
		isOn: (s) => s.showTrainTimetable,
		toggle: (s) => s.toggleShowTrainTimetable,
		shortcut: "toggleTrainTimetable",
	},
	{
		label: "Long service references",
		isOn: (s) => s.showLongServiceRefs,
		toggle: (s) => s.toggleShowLongServiceRefs,
	},
	{
		label: "Show grid",
		isOn: (s) => s.showGrid,
		toggle: (s) => s.toggleShowGrid,
		shortcut: "toggleGrid",
	},
	{
		label: "Signals on the right",
		isOn: (s) => s.signalsOnRight,
		toggle: (s) => s.toggleSignalsOnRight,
	},
	{
		label: "Warning sound",
		isOn: (s) => s.warningSound,
		toggle: (s) => s.toggleWarningSound,
	},
	{
		label: "Heatmaps: red is high",
		isOn: (s) => s.heatmapRedHigh,
		toggle: (s) => s.toggleHeatmapRedHigh,
	},
];

function SettingToggle({ label, isOn, toggle, shortcut }: Setting) {
	const checked = useEditorStore(isOn);
	const onToggle = useEditorStore(toggle);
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
					{SETTINGS.map((setting) => (
						<SettingToggle key={setting.label} {...setting} />
					))}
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
