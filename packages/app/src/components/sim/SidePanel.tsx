import { SidebarSimple } from "@phosphor-icons/react";
import { type ReactNode, useId, useState } from "react";
import { Button } from "#/components/ui/button";
import { cn } from "#/lib/utils";
import { useTimetableStore } from "#/store/timetable-store";

const PANELS = {
	timetable: { name: "timetable", width: "w-[34rem]" },
	operate: { name: "operate panel", width: "w-[24rem]" },
};

/**
 * why: too narrow a window has no room to dock the panel, so there it lies over
 * the map and can be hidden. Its stacking level is under the mode switcher and
 * notices, whose row the top padding keeps clear, and `invisible` keeps drafts
 * and scroll position that unmounting or `hidden` could lose.
 */
export function SidePanel({
	panel,
	children,
}: {
	panel: keyof typeof PANELS;
	children: ReactNode;
}) {
	const id = useId();
	const [hidden, setHidden] = useState(false);
	const picking = useTimetableStore((s) => s.pendingCellPick !== null);
	const shown = !hidden && !picking;
	const { name, width } = PANELS[panel];
	const label = `${shown ? "Hide" : "Show"} ${name}`;

	const toggle = () => {
		setHidden(shown);
		// why: a pick is what holds the panel back, so asking for the panel gives the pick up.
		if (picking) useTimetableStore.getState().cancelCellPick();
	};

	return (
		<>
			<Button
				variant="outline"
				size="sm"
				className="absolute right-2 top-5 z-10 bg-background lg:hidden"
				aria-expanded={shown}
				aria-controls={id}
				title={label}
				onClick={toggle}
			>
				<SidebarSimple className="-scale-x-100" />
				<span className="max-md:sr-only">{label}</span>
			</Button>
			<div
				id={id}
				// why: only a panel on screen takes room from the map when the railway is framed.
				data-side-panel={shown ? "" : undefined}
				className={cn(
					"flex shrink-0 flex-col border-l border-border bg-background max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-[5] max-lg:max-w-full max-lg:pt-16",
					width,
					!shown && "max-lg:invisible",
				)}
			>
				{children}
			</div>
		</>
	);
}

/** why: the field that asked for the click is hidden with the panel, and a touch screen has no Escape key. */
export function CellPickNotice() {
	const picking = useTimetableStore((s) => s.pendingCellPick !== null);
	const cancel = useTimetableStore((s) => s.cancelCellPick);
	if (!picking) return null;
	return (
		<div
			role="status"
			className="pointer-events-auto flex items-center gap-2 rounded-xl border border-border bg-background/95 px-3 py-1.5 text-xs shadow-sm backdrop-blur-sm lg:hidden"
		>
			Click the map to pick a square
			<Button variant="outline" size="xs" onClick={cancel}>
				Cancel
			</Button>
		</div>
	);
}
