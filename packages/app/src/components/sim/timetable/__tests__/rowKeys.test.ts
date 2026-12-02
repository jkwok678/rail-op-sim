import { describe, expect, it } from "vitest";
import {
	alignRowKeys,
	contentRowKeys,
} from "#/components/sim/timetable/rowKeys";

function counter() {
	let n = 0;
	return () => {
		n += 1;
		return `k${n}`;
	};
}

describe("alignRowKeys", () => {
	it("mints a key for each row of a new list", () => {
		const a = { id: "a" };
		const b = { id: "b" };
		expect(alignRowKeys([], [], [a, b], counter())).toEqual(["k1", "k2"]);
	});

	it("keeps a row's key when a row is inserted or removed around it", () => {
		const a = { id: "a" };
		const b = { id: "b" };
		const c = { id: "c" };
		const mint = counter();
		const [first, second] = alignRowKeys([], [], [a, b], mint);
		const inserted = alignRowKeys(
			[a, b],
			[first ?? "", second ?? ""],
			[a, c, b],
			mint,
		);
		expect(inserted).toEqual([first, "k3", second]);
		const [, insertedMiddle, insertedLast] = inserted;
		expect(
			alignRowKeys(
				[a, c, b],
				[first ?? "", insertedMiddle ?? "", insertedLast ?? ""],
				[c, b],
				mint,
			),
		).toEqual(["k3", second]);
	});

	it("follows a row when the list is reordered", () => {
		const a = { id: "a" };
		const b = { id: "b" };
		const mint = counter();
		const [first, second] = alignRowKeys([], [], [a, b], mint);
		expect(
			alignRowKeys([a, b], [first ?? "", second ?? ""], [b, a], mint),
		).toEqual([second, first]);
	});

	it("keeps the key when a row object is replaced in its slot", () => {
		const a = { id: "a" };
		const b = { id: "b" };
		const edited = { id: "b2" };
		const mint = counter();
		const keys = alignRowKeys([], [], [a, b], mint);
		expect(alignRowKeys([a, b], keys, [a, edited], mint)).toEqual(keys);
	});

	it("keeps the key when the only row is edited", () => {
		const a = { id: "a" };
		const edited = { id: "a2" };
		const mint = counter();
		const keys = alignRowKeys([], [], [a], mint);
		expect(alignRowKeys([a], keys, [edited], mint)).toEqual(keys);
	});

	it("mints fresh keys when the list is replaced", () => {
		const a = { id: "a" };
		const b = { id: "b" };
		const c = { id: "c" };
		const d = { id: "d" };
		const mint = counter();
		const keys = alignRowKeys([], [], [a, b], mint);
		expect(alignRowKeys([a, b], keys, [c, d], mint)).toEqual(["k3", "k4"]);
	});
});

describe("alignRowKeys with a repeated row object", () => {
	it("gives each occurrence its own key", () => {
		const a = { id: "a" };
		const b = { id: "b" };
		const mint = counter();
		const [first, second] = alignRowKeys([], [], [a, b], mint);
		const keys = alignRowKeys(
			[a, b],
			[first ?? "", second ?? ""],
			[a, b, a],
			mint,
		);
		expect(new Set(keys).size).toBe(3);
		expect(keys.slice(0, 2)).toEqual([first, second]);
	});
});

describe("contentRowKeys", () => {
	it("gives repeated content its own key", () => {
		const keys = contentRowKeys(["stop", "pass", "stop"]);
		expect(new Set(keys).size).toBe(3);
		expect(keys[0]).not.toBe(keys[2]);
	});
});
