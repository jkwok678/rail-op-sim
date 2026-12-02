import type * as React from "react";

import { cn } from "#/lib/utils.ts";

/**
 * why: `data-slot="kbd"` is what the tooltip styles already target, and
 * `currentColor` so one cap reads on a dark tooltip and a light panel.
 */
function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
	return (
		<kbd
			data-slot="kbd"
			className={cn(
				"inline-flex h-4.5 min-w-4.5 shrink-0 items-center justify-center px-1",
				"font-sans text-[10px] font-semibold leading-none tabular-nums",
				"border border-current/20 bg-current/10 text-current/90",
				className,
			)}
			{...props}
		/>
	);
}

/** why: an empty list renders nothing, so a platform-dependent key stays out of the server render. */
function KbdGroup({
	keys,
	className,
	...props
}: React.ComponentProps<"span"> & { keys: string[] }) {
	if (keys.length === 0) return null;
	return (
		<span
			className={cn("inline-flex shrink-0 items-center gap-0.5", className)}
			{...props}
		>
			{/* why: a combo cannot repeat a cap, so the cap text is a stable key. */}
			{keys.map((key) => (
				<Kbd key={key}>{key}</Kbd>
			))}
		</span>
	);
}

export { Kbd, KbdGroup };
