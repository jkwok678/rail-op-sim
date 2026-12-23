import type { ServiceRef } from "./types";

/**
 * why: the last four characters are the headcode, so a clash is settled in the
 * prefix. A caller naming thousands of services passes `nextPrefix`, so that
 * each clash starts from the last prefix tried instead of from the first.
 */
export function uniqueRef(
	ref: ServiceRef,
	taken: ReadonlySet<ServiceRef>,
	nextPrefix = new Map<ServiceRef, number>(),
): ServiceRef {
	if (!taken.has(ref)) return ref;
	for (let n = nextPrefix.get(ref) ?? 2; ; n++) {
		// why: four digits and a dash would push out the first character of the headcode.
		const prefix = n < 1000 ? `${n}-` : `${n}`;
		const candidate = `${prefix}${ref.slice(-(8 - prefix.length))}`;
		if (taken.has(candidate)) continue;
		nextPrefix.set(ref, n + 1);
		return candidate;
	}
}
