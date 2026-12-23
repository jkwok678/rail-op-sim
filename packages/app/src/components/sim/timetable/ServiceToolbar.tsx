import {
	ArrowDown,
	ArrowUp,
	Clipboard,
	Copy,
	Scissors,
} from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Button } from "#/components/ui/button";
import { placement } from "#/editor/placement";
import { useServiceToolbar } from "#/hooks/useServiceToolbar";
import { useShortcutDisplay } from "#/hooks/useShortcutDisplay";
import type { ShortcutId } from "#/lib/shortcuts";
import { useTimetableStore } from "#/store/timetable-store";

function ToolButton({
	label,
	shortcut,
	enabled,
	reason,
	onClick,
	children,
}: {
	label: string;
	shortcut: ShortcutId;
	enabled: boolean;
	reason?: string | undefined;
	onClick: () => void;
	children: ReactNode;
}) {
	const key = useShortcutDisplay(shortcut);
	return (
		<Button
			variant="ghost"
			size="icon-sm"
			// why: a disabled button ignores the pointer, which would hide the title that gives the reason.
			className={reason ? "disabled:pointer-events-auto" : undefined}
			aria-label={label}
			title={reason ?? `${label} (${key})`}
			disabled={!enabled}
			onClick={onClick}
		>
			{children}
		</Button>
	);
}

export function ServiceToolbar() {
	const { sorted, canCopy, canPaste, canMoveUp, canMoveDown } =
		useServiceToolbar();
	const noMove = sorted
		? "Services can only be moved in timetable order"
		: undefined;
	const store = useTimetableStore.getState;
	const map = placement.current?.map ?? null;

	return (
		<div className="flex border-b border-border p-1">
			<ToolButton
				label="Cut service"
				shortcut="cut"
				enabled={canCopy}
				onClick={() => store().cutService(map)}
			>
				<Scissors />
			</ToolButton>
			<ToolButton
				label="Copy service"
				shortcut="copy"
				enabled={canCopy}
				onClick={() => store().copyService()}
			>
				<Copy />
			</ToolButton>
			<ToolButton
				label="Paste service"
				shortcut="paste"
				enabled={canPaste}
				onClick={() => store().pasteService(map)}
			>
				<Clipboard />
			</ToolButton>
			<ToolButton
				label="Move service up"
				shortcut="moveServiceUp"
				enabled={canMoveUp}
				reason={noMove}
				onClick={() => store().moveService(-1, map)}
			>
				<ArrowUp />
			</ToolButton>
			<ToolButton
				label="Move service down"
				shortcut="moveServiceDown"
				enabled={canMoveDown}
				reason={noMove}
				onClick={() => store().moveService(1, map)}
			>
				<ArrowDown />
			</ToolButton>
		</div>
	);
}
