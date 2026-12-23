import type { ServiceRef } from "./types";

/** why: the last four characters are the headcode, so a clash is settled in the prefix. */
export function uniqueRef(
	ref: ServiceRef,
	taken: ReadonlySet<ServiceRef>,
): ServiceRef {
	if (!taken.has(ref)) return ref;
	for (let n = 2; ; n++) {
		const prefix = `${n}-`;
		const candidate = `${prefix}${ref.slice(-(8 - prefix.length))}`;
		if (!taken.has(candidate)) return candidate;
	}
}
