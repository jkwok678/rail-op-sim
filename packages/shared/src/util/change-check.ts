/**
 * why: answers whether a list differs from the one it was last given, item by
 * item with `Object.is`, so a caller can skip work whose inputs are the same.
 * The first list always counts as a change. The list is kept, not copied, so
 * pass one that will not be altered afterwards.
 */
export function changeCheck(): (next: readonly unknown[]) => boolean {
	let last: readonly unknown[] | null = null;
	return (next) => {
		const before = last;
		last = next;
		return (
			before === null ||
			before.length !== next.length ||
			next.some((item, i) => !Object.is(item, before[i]))
		);
	};
}
