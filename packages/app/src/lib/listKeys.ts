/** why: items can share a text, and React needs a key that tells them apart. */
export function withKeys<T>(
	items: readonly T[],
	textOf: (item: T) => string,
): { key: string; item: T }[] {
	const counts = new Map<string, number>();
	return items.map((item) => {
		const text = textOf(item);
		const n = (counts.get(text) ?? 0) + 1;
		counts.set(text, n);
		return { key: `${text}#${n}`, item };
	});
}
