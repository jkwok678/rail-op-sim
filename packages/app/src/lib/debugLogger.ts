/**
 * why: silent unless VITE_DEBUG_LOG names a subsystem or `*`. `console.debug`
 * so DevTools can filter it.
 */

type Subsystem =
	| "store"
	| "placement"
	| "trackLayer"
	| "directionLayer"
	| "textureCache"
	| "pixi"
	| "saveload"
	| "sim"
	| "ui";

const enabled = new Set(
	(import.meta.env.VITE_DEBUG_LOG ?? "")
		.split(",")
		.map((part: string) => part.trim())
		.filter(Boolean),
);
const allEnabled = enabled.has("*");

export function debugLog(
	subsystem: Subsystem,
	message: string,
	...data: unknown[]
): void {
	if (!allEnabled && !enabled.has(subsystem)) return;
	console.debug(`[${subsystem}] ${message}`, ...data);
}
