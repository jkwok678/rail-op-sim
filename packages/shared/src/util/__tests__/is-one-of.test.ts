import { describe, expect, it } from "vitest";
import { isOneOf } from "../is-one-of";

const KINDS = ["stop", "pass"] as const;
const SPEEDS = [1, 2, 4] as const;

describe("isOneOf", () => {
	it("accepts a listed string or number", () => {
		expect(isOneOf(KINDS, "stop")).toBe(true);
		expect(isOneOf(SPEEDS, 4)).toBe(true);
	});

	it("rejects anything else, including a lookalike of another type", () => {
		expect(isOneOf(KINDS, "start")).toBe(false);
		expect(isOneOf(KINDS, 1)).toBe(false);
		expect(isOneOf(SPEEDS, 3)).toBe(false);
		expect(isOneOf(SPEEDS, "1")).toBe(false);
		expect(isOneOf(KINDS, null)).toBe(false);
		expect(isOneOf(KINDS, undefined)).toBe(false);
		expect(isOneOf([], "stop")).toBe(false);
	});

	it("narrows the value to the list's members", () => {
		const value: unknown = "pass";
		let narrowed: (typeof KINDS)[number] | null = null;
		if (isOneOf(KINDS, value)) narrowed = value;
		expect(narrowed).toBe("pass");
	});
});
