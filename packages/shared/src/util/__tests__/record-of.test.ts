import { describe, expect, it } from "vitest";
import { recordOf } from "../record-of";

describe("recordOf", () => {
	it("maps each key through the function, last duplicate winning", () => {
		let n = 0;
		expect(recordOf(["a", "b", "a"], () => n++)).toEqual({ a: 2, b: 1 });
	});

	it("returns an empty record when there are no keys", () => {
		const keys: readonly string[] = [];
		expect(recordOf(keys, (key) => key.length)).toEqual({});
	});

	it("keeps number and symbol keys", () => {
		const token = Symbol("gate");
		const record = recordOf([0, token] as const, (key) =>
			typeof key === "symbol" ? "symbol" : key + 1,
		);
		expect(record[0]).toBe(1);
		expect(record[token]).toBe("symbol");
	});

	it("keys the result by the list's members", () => {
		const keys = ["stop", "pass"] as const;
		const record = recordOf(keys, (key) => key.length);
		const lengths: Record<(typeof keys)[number], number> = record;
		expect(lengths).toEqual({ stop: 4, pass: 4 });
	});
});
