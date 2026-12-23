import { X } from "@phosphor-icons/react";
import { holdClockForWarnings } from "#/lib/operateActions";
import { cn } from "#/lib/utils";
import { useOperateStore } from "#/store/operate-store";

/**
 * why: RailOS §10.1. The newest ten warnings sit over the map, newest first.
 * The newest is red and bold. Right-click removes one, and so does its button,
 * for the keyboard and touch. The region stays mounted when empty, because a
 * screen reader only announces what is added to a region it already knows.
 * The list takes the pointer only while it has warnings, so moving across the
 * gap between lines keeps the clock held instead of leaving and re-entering.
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
			<ul
				onPointerEnter={(e) => {
					if (warnings.length > 0 && e.pointerType !== "touch") {
						holdClockForWarnings(true);
					}
				}}
				onPointerLeave={() => holdClockForWarnings(false)}
				className={cn(
					"flex flex-col gap-0.5",
					warnings.length > 0 ? "pointer-events-auto" : "pointer-events-none",
				)}
			>
				{[...warnings].reverse().map((warning, i) => (
					<li
						key={warning.seq}
						data-testid="warning-line"
						onContextMenu={(e) => {
							e.preventDefault();
							remove(warning.seq);
						}}
						className={cn(
							"flex items-start gap-1 rounded-md border bg-background/90 py-0.5 pl-2 pr-0.5 text-xs shadow-sm backdrop-blur-sm",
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
