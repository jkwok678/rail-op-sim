import { expect, it } from "vitest";
import { uniqueRef } from "../serviceRefs";

it("settles a clash in the prefix, keeping the headcode and the length limit", () => {
	expect(uniqueRef("1A01", new Set())).toBe("1A01");
	expect(uniqueRef("1A01", new Set(["1A01"]))).toBe("2-1A01");
	expect(uniqueRef("1A01", new Set(["1A01", "2-1A01"]))).toBe("3-1A01");
	expect(uniqueRef("ABCD1A01", new Set(["ABCD1A01"]))).toBe("2-CD1A01");
});

it("keeps the headcode past a thousand clashes", () => {
	const taken = new Set(["1A01"]);
	for (let i = 0; i < 1200; i++) taken.add(uniqueRef("1A01", taken));
	expect(taken.size).toBe(1201);
	for (const ref of taken) expect(ref).toMatch(/^.{0,4}1A01$/);
});
