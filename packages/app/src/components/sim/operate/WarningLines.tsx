import { X } from "@phosphor-icons/react";
import { holdClockForWarnings } from "#/lib/operateActions";
import { cn } from "#/lib/utils";
import { useOperateStore } from "#/store/operate-store";

/**
 * why: RailOS §10.1. The newest ten warnings sit over the map, newest first.
 * The newest is red and bold. Right-click removes one, and so does its button,
 * for the keyboard and touch. The region stays mounted when empty, because a
 * screen reader only announces what is added to a region it already knows.
 * Only the lines take the pointer, so the map stays clickable between them.
 */
export function WarningLines() {
	const warnings = useOperateStore((s) => s.warnings);
	const removeWarning = useOperateStore((s) => s.removeWarning);
	const remove = (seq: number) => {
		holdClockForWarnings(false);
		removeWarning(seq);
	};
	return (
		<div
			role="log"
			aria-live="polite"
			aria-relevant="additions"
			aria-label="Warnings"
			className="pointer-events-none flex w-full flex-col gap-0.5 -mt-2 has-[li]:mt-0"
		>
			<ul className="flex flex-col gap-0.5">
				{[...warnings].reverse().map((warning, i) => (
					<li
						key={warning.seq}
						data-testid="warning-line"
						onContextMenu={(e) => {
							e.preventDefault();
							remove(warning.seq);
						}}
						onPointerEnter={(e) => {
							if (e.pointerType !== "touch") holdClockForWarnings(true);
						}}
						onPointerLeave={() => holdClockForWarnings(false)}
						className={cn(
							"pointer-events-auto flex items-start gap-1 rounded-md border bg-background/90 py-0.5 pl-2 pr-0.5 text-xs shadow-sm backdrop-blur-sm",
							i === 0
								? "font-bold text-red-700 dark:text-red-400"
								: "text-blue-700 dark:text-blue-300",
						)}
					>
						<span className="min-w-0 flex-1 break-words">{warning.text}</span>
						<button
							type="button"
							aria-label={`Remove warning: ${warning.text}`}
							title="Remove this warning"
							onClick={() => remove(warning.seq)}
							className="shrink-0 rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
						>
							<X aria-hidden className="size-3" />
						</button>
					</li>
				))}
			</ul>
		</div>
	);
}
