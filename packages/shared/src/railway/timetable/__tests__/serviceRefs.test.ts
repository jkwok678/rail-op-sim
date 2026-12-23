import { expect, it } from "vitest";
import { uniqueRef } from "../serviceRefs";

it("settles a clash in the prefix, keeping the headcode and the length limit", () => {
	expect(uniqueRef("1A01", new Set())).toBe("1A01");
	expect(uniqueRef("1A01", new Set(["1A01"]))).toBe("2-1A01");
	expect(uniqueRef("1A01", new Set(["1A01", "2-1A01"]))).toBe("3-1A01");
	expect(uniqueRef("ABCD1A01", new Set(["ABCD1A01"]))).toBe("2-CD1A01");
});
