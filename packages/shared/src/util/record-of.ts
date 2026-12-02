function hasEveryKey<K extends PropertyKey, V>(
	record: Partial<Record<K, V>>,
	keys: readonly K[],
): record is Record<K, V> {
	return keys.every((key) => Object.hasOwn(record, key));
}

export function recordOf<K extends PropertyKey, V>(
	keys: readonly K[],
	f: (key: K) => V,
): Record<K, V> {
	const record: Partial<Record<K, V>> = {};
	for (const key of keys) record[key] = f(key);
	if (!hasEveryKey(record, keys)) throw new Error("recordOf: missing key");
	return record;
}
