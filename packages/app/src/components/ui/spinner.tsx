import { CircleNotch } from "@phosphor-icons/react";

import { cn } from "#/lib/utils.ts";

/** why: a label, because the glyph alone says nothing to a screen reader. */
function Spinner({
	label = "Loading",
	className,
}: {
	label?: string;
	className?: string;
}) {
	return (
		<CircleNotch
			role="status"
			aria-label={label}
			className={cn("size-4 animate-spin text-muted-foreground", className)}
		/>
	);
}

export { Spinner };
