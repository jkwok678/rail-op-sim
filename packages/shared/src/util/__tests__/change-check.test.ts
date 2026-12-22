import { describe, expect, it } from "vitest";
import { changeCheck } from "../change-check";

describe("changeCheck", () => {
	it("counts the first list as a change, even an empty one", () => {
		expect(changeCheck()([])).toBe(true);
	});

	it("sees no change in an equal list", () => {
		const changed = changeCheck();
		const item = {};
		changed([1, "a", null, item]);
		expect(changed([1, "a", null, item])).toBe(false);
	});

	it("sees a different item, an equal but separate object, and a new length", () => {
		const changed = changeCheck();
		changed([1, 2]);
		expect(changed([1, 3])).toBe(true);
		expect(changed([1, {}])).toBe(true);
		expect(changed([1, {}])).toBe(true);
		expect(changed([1])).toBe(true);
		expect(changed([1, undefined])).toBe(true);
	});

	it("compares with the last list given, not the first", () => {
		const changed = changeCheck();
		changed([1]);
		changed([2]);
		expect(changed([2])).toBe(false);
		expect(changed([1])).toBe(true);
	});
});
