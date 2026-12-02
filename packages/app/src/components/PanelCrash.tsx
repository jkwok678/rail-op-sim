import { WarningCircle } from "@phosphor-icons/react";
import type { CSSProperties } from "react";
import { Button } from "#/components/ui/button";
import { cn } from "#/lib/utils";

/**
 * why: className and style put the fallback where the panel was, so crash
 * cards do not overlap the canvas. compact is for slots too narrow for text.
 */
export function PanelCrash({
	name,
	error,
	reset,
	className,
	style,
	compact = false,
}: {
	name: string;
	error: Error;
	reset: () => void;
	className?: string;
	style?: CSSProperties;
	compact?: boolean;
}) {
	return (
		<div
			role="alert"
			style={style}
			title={compact ? `${name} stopped working: ${error.message}` : undefined}
			className={cn(
				"flex flex-col gap-1.5 bg-background/95 p-3 text-xs",
				compact && "items-center gap-1 p-1",
				className,
			)}
		>
			{compact ? (
				<>
					<WarningCircle className="size-4 text-destructive" />
					<span className="sr-only">{name} stopped working</span>
				</>
			) : (
				<>
					<p className="font-medium text-destructive">{name} stopped working</p>
					<p className="break-words text-[10px] text-muted-foreground">
						{error.message}
					</p>
				</>
			)}
			<Button
				variant="outline"
				size="xs"
				className="self-start"
				onClick={reset}
			>
				{compact ? "Retry" : "Try again"}
			</Button>
		</div>
	);
}
