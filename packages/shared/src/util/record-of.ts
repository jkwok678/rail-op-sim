export function recordOf<K extends PropertyKey, V>(
	keys: readonly K[],
	f: (key: K) => V,
): Record<K, V> {
	// why: a runtime list cannot prove every key was written.
	const record = {} as Record<K, V>;
	for (const key of keys) record[key] = f(key);
	return record;
}
