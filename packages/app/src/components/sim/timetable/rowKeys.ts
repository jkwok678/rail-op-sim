import { useState } from "react";

let nextRowKey = 0;

function mintRowKey(): string {
	nextRowKey += 1;
	return `row-${nextRowKey}`;
}

function keysByRow<T extends object>(
	rows: readonly T[],
	keys: readonly string[],
): Map<T, string> {
	const keyByRow = new Map<T, string>();
	for (let index = 0; index < rows.length; index++) {
		const row = rows.at(index);
		const key = keys.at(index);
		if (row !== undefined && key !== undefined && !keyByRow.has(row)) {
			keyByRow.set(row, key);
		}
	}
	return keyByRow;
}

function unmatchedSlots<T extends object>(
	rows: readonly T[],
	keys: readonly string[],
	matched: ReadonlySet<T>,
): { indexes: number[]; keys: string[] } {
	const indexes: number[] = [];
	const slotKeys: string[] = [];
	for (let index = 0; index < rows.length; index++) {
		const row = rows.at(index);
		const key = keys.at(index);
		if (row === undefined || key === undefined || matched.has(row)) continue;
		indexes.push(index);
		slotKeys.push(key);
	}
	return { indexes, keys: slotKeys };
}

function sameIndexes(
	left: readonly number[],
	right: readonly number[],
): boolean {
	return (
		left.length === right.length &&
		left.every((value, index) => value === right.at(index))
	);
}

/**
 * why: an edit replaces the row object, so the key has to follow the slot
 * when every other row is still the same object. A fresh list (nothing
 * shared with the previous one) gets new keys.
 */
export function alignRowKeys<T extends object>(
	prevRows: readonly T[],
	prevKeys: readonly string[],
	nextRows: readonly T[],
	mint: () => string = mintRowKey,
): string[] {
	if (prevRows.length === 0 || prevKeys.length !== prevRows.length) {
		return nextRows.map(() => mint());
	}

	const keyByRow = keysByRow(prevRows, prevKeys);
	const seen = new Set<T>();
	const draft = nextRows.map((row) => {
		if (seen.has(row)) return undefined;
		seen.add(row);
		return keyByRow.get(row);
	});
	const matched = new Set(nextRows.filter((row) => keyByRow.has(row)));
	const removed = unmatchedSlots(prevRows, prevKeys, matched);
	const added = draft.flatMap((key, index) =>
		key === undefined ? [index] : [],
	);
	const keptSome = matched.size > 0;
	const soleEdit = prevRows.length === 1 && nextRows.length === 1;
	const inPlace = (keptSome || soleEdit) && sameIndexes(removed.indexes, added);

	const reused = inPlace
		? draft.map((key, index) => {
				const slot = added.indexOf(index);
				return slot === -1 ? key : removed.keys.at(slot);
			})
		: draft;

	return reused.map((key) => key ?? mint());
}

export function contentRowKeys(bases: readonly string[]): string[] {
	const seen = new Map<string, number>();
	return bases.map((base) => {
		const count = seen.get(base) ?? 0;
		seen.set(base, count + 1);
		return `${base}\0${count}`;
	});
}

/**
 * why: action and exit rows have no persisted id, and a content key changes
 * when a field commits, which remounts the input and drops the caret. The key
 * is minted when the row appears and then follows the object.
 */
export function useStableRowKeys<T extends object>(
	rows: readonly T[],
	scope: string,
): string[] {
	const [stored, setStored] = useState<{
		scope: string;
		rows: readonly T[];
		keys: string[];
	}>(() => ({ scope, rows, keys: alignRowKeys([], [], rows) }));

	if (stored.scope === scope && stored.rows === rows) {
		return stored.keys;
	}

	if (
		stored.rows.length === rows.length &&
		rows.every((row, index) => stored.rows.at(index) === row)
	) {
		setStored({ scope, rows, keys: stored.keys });
		return stored.keys;
	}

	const sameScope = stored.scope === scope;
	const keys = alignRowKeys(
		sameScope ? stored.rows : [],
		sameScope ? stored.keys : [],
		rows,
	);
	setStored({ scope, rows, keys });
	return keys;
}
