export function isOneOf<T extends string | number>(
	list: readonly T[],
	v: unknown,
): v is T {
	return list.some((x) => x === v);
}
