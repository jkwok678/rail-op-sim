import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { MinHeap } from "../min-heap";

function drain<T>(heap: MinHeap<T>): T[] {
	const out: T[] = [];
	for (let next = heap.pop(); next !== undefined; next = heap.pop()) {
		out.push(next);
	}
	return out;
}

describe("MinHeap", () => {
	it("gives nothing when empty", () => {
		expect(new MinHeap<number>((a, b) => a < b).pop()).toBeUndefined();
	});

	it("gives every item back in order, repeats included", () => {
		fc.assert(
			fc.property(fc.array(fc.integer({ min: 0, max: 50 })), (values) => {
				const heap = new MinHeap<number>((a, b) => a < b);
				for (const value of values) heap.push(value);
				expect(drain(heap)).toEqual([...values].sort((a, b) => a - b));
			}),
		);
	});

	it("keeps its order when items are added between pops", () => {
		const heap = new MinHeap<number>((a, b) => a < b);
		for (const value of [5, 3, 8]) heap.push(value);
		expect(heap.pop()).toBe(3);
		for (const value of [1, 6]) heap.push(value);
		expect(drain(heap)).toEqual([1, 5, 6, 8]);
	});

	it("orders by the comparison it is given", () => {
		const heap = new MinHeap<{ name: string; cost: number }>(
			(a, b) => a.cost > b.cost,
		);
		heap.push({ name: "low", cost: 1 });
		heap.push({ name: "high", cost: 9 });
		heap.push({ name: "middle", cost: 5 });
		expect(drain(heap).map((item) => item.name)).toEqual([
			"high",
			"middle",
			"low",
		]);
	});
});
