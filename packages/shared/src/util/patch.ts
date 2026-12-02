/**
 * why: a key set to `undefined` clears that optional field. Storing
 * `undefined` would fail `exactOptionalPropertyTypes`.
 */
export type Patch<T> = { [K in keyof T]?: T[K] | undefined };

/**
 * why: undefined keys are omitted, so an optional field is absent rather than
 * present-but-undefined. The result is a fresh object, not an instance of
 * `base`'s class.
 */
export function applyPatch<T extends object>(
	base: T,
	patch: Patch<NoInfer<T>>,
): T {
	const merged: Record<string, unknown> = { ...base, ...patch };
	return Object.fromEntries(
		Object.entries(merged).filter(([, value]) => value !== undefined),
	) as T;
}
