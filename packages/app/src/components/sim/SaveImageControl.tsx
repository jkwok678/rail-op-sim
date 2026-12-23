import { Image } from "@phosphor-icons/react";
import { DropdownMenu } from "radix-ui";
import { useState } from "react";
import { Button } from "#/components/ui/button";
import { Spinner } from "#/components/ui/spinner";
import { type MapImageKind, saveMapImage } from "#/lib/mapImageFile";
import { useModeStore } from "#/store/mode-store";

const LABEL = "Save map as an image";

const CHOICES: { kind: MapImageKind; label: string }[] = [
	{ kind: "plain", label: "Plain" },
	{ kind: "grid", label: "With the grid" },
	{ kind: "directions", label: "With directions" },
	{ kind: "operating", label: "As it is operating now" },
];

export function SaveImageControl() {
	const operating = useModeStore((s) => s.mode === "operate");
	const [saving, setSaving] = useState(false);
	const choices = CHOICES.filter(
		({ kind }) => operating || kind !== "operating",
	);

	const save = async (kind: MapImageKind) => {
		setSaving(true);
		await saveMapImage(kind);
		setSaving(false);
	};

	return (
		<DropdownMenu.Root modal={false}>
			<DropdownMenu.Trigger asChild disabled={saving}>
				<Button
					variant="ghost"
					size="icon-xs"
					aria-label={LABEL}
					aria-busy={saving}
					title={LABEL}
				>
					{saving ? <Spinner label="Making the image" /> : <Image />}
				</Button>
			</DropdownMenu.Trigger>
			<DropdownMenu.Portal>
				<DropdownMenu.Content
					// why: a key pressed in the menu must not also reach the editor's shortcuts.
					onKeyDown={(e) => e.stopPropagation()}
					onEscapeKeyDown={(e) => e.stopPropagation()}
					side="top"
					align="end"
					sideOffset={4}
					className="z-50 w-48 rounded-none bg-popover p-1 text-xs text-popover-foreground ring-1 ring-foreground/10 shadow-md"
				>
					{choices.map(({ kind, label }) => (
						<DropdownMenu.Item
							key={kind}
							onSelect={() => void save(kind)}
							className="cursor-default px-2 py-1.5 outline-none data-highlighted:bg-muted data-highlighted:text-foreground"
						>
							{label}
						</DropdownMenu.Item>
					))}
				</DropdownMenu.Content>
			</DropdownMenu.Portal>
		</DropdownMenu.Root>
	);
}
