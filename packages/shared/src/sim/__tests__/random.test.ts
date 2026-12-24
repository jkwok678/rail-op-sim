import { describe, expect, it } from "vitest";
import { randomBelow, seedRandom } from "../random";

const draw = (seed: number, n: number, count: number) => {
	const state = seedRandom(seed);
	return Array.from({ length: count }, () => randomBelow(state, n));
};

describe("random numbers", () => {
	it("repeat for one seed, and differ for the next", () => {
		expect(draw(7, 1000, 20)).toEqual(draw(7, 1000, 20));
		expect(draw(7, 1000, 20)).not.toEqual(draw(8, 1000, 20));
	});

	it("are whole numbers from 0 to one below the limit, evenly spread", () => {
		const counts = new Map<number, number>();
		for (const n of draw(1, 10, 100_000)) {
			counts.set(n, (counts.get(n) ?? 0) + 1);
		}
		expect([...counts.keys()].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
		for (const count of counts.values()) {
			expect(count).toBeGreaterThan(9_500);
			expect(count).toBeLessThan(10_500);
		}
	});

	it("keep a state that JSON carries unchanged", () => {
		const state = seedRandom(2 ** 32 - 1);
		for (let i = 0; i < 100; i++) randomBelow(state, 5);
		expect(JSON.parse(JSON.stringify(state))).toEqual(state);
		for (const word of state) {
			expect(Number.isInteger(word) && word >= 0 && word < 2 ** 32).toBe(true);
		}
	});
});
