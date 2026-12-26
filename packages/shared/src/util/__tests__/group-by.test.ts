import { expect, it } from "vitest";
import { groupBy } from "../group-by";

it("groups items by key, keeping the order of both", () => {
	const groups = groupBy(["pass", "stop", "pick", "start"], (word) => word[0]);
	expect([...groups]).toEqual([
		["p", ["pass", "pick"]],
		["s", ["stop", "start"]],
	]);
});

it("makes no groups from no items", () => {
	expect(groupBy([], String).size).toBe(0);
});
