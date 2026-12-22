import type { SimView, TrainView, ViewSeg } from "@rail-op-sim/shared";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { defined, simView, trainView } from "#/lib/__tests__/test-helpers";
import { createTrainMotion, slideBetween } from "#/renderer/trainMotion";

const LEFT = 3;
const RIGHT = 5;

const cell = (gx: number, from = 0, to = 1): ViewSeg => ({
	gx,
	gy: 0,
	entry: LEFT,
	exit: RIGHT,
	from,
	to,
});

/** A two-cell train on straight track heading right, its front `front` cells along. */
const trainAt = (front: number): ViewSeg[] => {
	const rear = front - 2;
	const segs: ViewSeg[] = [];
	for (let gx = Math.floor(rear); gx < front; gx++) {
		segs.push(cell(gx, Math.max(0, rear - gx), Math.min(1, front - gx)));
	}
	return segs;
};

const frontOf = (segs: readonly ViewSeg[]): number => {
	const last = defined(segs.at(-1), "front segment");
	return last.gx + last.to;
};
const lengthOf = (segs: readonly ViewSeg[]): number =>
	segs.reduce((sum, seg) => sum + seg.to - seg.from, 0);

const slide = (from: ViewSeg[], to: ViewSeg[], fraction: number) =>
	defined(slideBetween(from, to), "slide")(fraction);

describe("slideBetween", () => {
	it("starts and ends exactly at the two updates", () => {
		const from = [cell(0), cell(1)];
		const to = [cell(0, 0.5), cell(1), cell(2, 0, 0.5)];
		expect(slide(from, to, 0)).toEqual(from);
		expect(slide(from, to, 1)).toEqual(to);
	});

	it("keeps a train's length and stays between the two updates", () => {
		fc.assert(
			fc.property(
				fc.integer({ min: 200, max: 400 }),
				fc.integer({ min: 1, max: 190 }),
				fc.integer({ min: 1, max: 99 }),
				(start, moved, percent) => {
					const [a, b] = [start / 100, (start + moved) / 100];
					const segs = slide(trainAt(a), trainAt(b), percent / 100);
					expect(lengthOf(segs)).toBeCloseTo(2);
					expect(frontOf(segs)).toBeCloseTo(a + ((b - a) * percent) / 100);
				},
			),
		);
	});

	it("slides on into the next cell when the updates share none", () => {
		const segs = slide([cell(0), cell(1)], [cell(2), cell(3)], 0.5);
		expect(segs).toEqual([cell(1), cell(2)]);
	});

	it("follows linked track across the map", () => {
		const far = { ...cell(40), gy: 12 };
		const segs = slide([cell(0), cell(1)], [cell(1), far], 0.5);
		expect(segs).toEqual([cell(0, 0.5), cell(1), { ...far, from: 0, to: 0.5 }]);
	});

	it.each([
		["stands still", [cell(0), cell(1)], [cell(0), cell(1)]],
		[
			"reverses",
			[cell(0), cell(1)],
			[
				{ ...cell(1), entry: RIGHT, exit: LEFT },
				{ ...cell(0), entry: RIGHT, exit: LEFT },
			],
		],
		["turns up elsewhere", [cell(0), cell(1)], [cell(8), cell(9)]],
		["turns up beside its track", [cell(0), cell(1)], [{ ...cell(2), gy: 1 }]],
		[
			"takes another way",
			[cell(0), cell(1)],
			[cell(0), { ...cell(1), exit: 8 }],
		],
		["has left", [cell(0), cell(1)], []],
		["was not on the railway", [], [cell(0)]],
	])("has nothing to slide when a train %s", (_, from, to) => {
		expect(slideBetween(from, to)).toBeNull();
	});
});

describe("createTrainMotion", () => {
	const train = (front: number, over: Partial<TrainView> = {}): TrainView =>
		trainView({ segs: trainAt(front), ...over });
	const at = (
		time: number,
		trains: TrainView[],
		over: Partial<SimView> = {},
	): SimView => simView({ time, speed: 1, trains, ...over });
	const front = (trains: readonly TrainView[] | null): number =>
		frontOf(defined(trains?.[0], "train").segs);

	it("shows the first update at once, and later ones by sliding to them", () => {
		const motion = createTrainMotion();
		expect(front(motion.show(at(0, [train(2)])))).toBe(2);
		expect(motion.show(at(0.1, [train(3)]))).toBeNull();
		expect(front(motion.advance(50))).toBeCloseTo(2.5);
		expect(front(motion.advance(50))).toBe(3);
	});

	it("draws nothing once it has caught up, or while no train moves", () => {
		const motion = createTrainMotion();
		motion.show(at(0, [train(2)]));
		expect(motion.advance(50)).toBeNull();
		motion.show(at(0.1, [train(2)]));
		expect(motion.advance(50)).toBeNull();
		expect(motion.advance(60)).not.toBeNull();
		expect(motion.advance(50)).toBeNull();
	});

	it("plays at the session's speed", () => {
		const motion = createTrainMotion();
		motion.show(at(0, [train(2)], { speed: 16 }));
		motion.show(at(1.6, [train(3)], { speed: 16 }));
		expect(front(motion.advance(50))).toBeCloseTo(2.5);
	});

	it("finishes the move when the clock is paused", () => {
		const motion = createTrainMotion();
		motion.show(at(0, [train(2)]));
		motion.show(at(0.1, [train(3)], { run: "paused" }));
		expect(front(motion.advance(200))).toBe(3);
		expect(motion.advance(16)).toBeNull();
	});

	it("shows a command's result at once while the clock stands still", () => {
		const motion = createTrainMotion();
		motion.show(at(5, [train(2)]));
		const shown = motion.show(at(5, [train(2, { headcode: "9Z99" })]));
		expect(shown?.[0]?.headcode).toBe("9Z99");
	});

	it("keeps a train until the update without it is due", () => {
		const motion = createTrainMotion();
		motion.show(at(0, [train(2)]));
		motion.show(at(0.1, []));
		expect(motion.advance(50)).toBeNull();
		expect(motion.advance(50)).toEqual([]);
	});

	it("moves a steady train steadily when updates come unevenly", () => {
		const motion = createTrainMotion();
		const speed = 0.5;
		motion.show(at(0, [train(2)]));
		const steps: number[] = [];
		let last = 2;
		for (let ms = 16; ms < 10_000; ms += 16) {
			// The engine publishes every seventh frame, in whole tenths of a second.
			if (ms % 112 === 0) {
				const time = Math.floor(ms / 100) / 10;
				motion.show(at(time, [train(2 + time * speed)]));
			}
			const shown = motion.advance(16);
			const now = shown ? front(shown) : last;
			if (ms > 3000) steps.push(now - last);
			last = now;
		}
		const even = 0.016 * speed;
		for (const step of steps) expect(step).toBeCloseTo(even, 6);
	});

	it("skips ahead when too many updates are waiting", () => {
		const motion = createTrainMotion();
		motion.show(at(0, [train(2)]));
		for (const n of [1, 2, 3]) {
			expect(motion.show(at(n / 10, [train(2 + n)]))).toBeNull();
		}
		expect(front(motion.show(at(0.4, [train(6)])))).toBe(3);
	});

	it("starts again when the view goes, or the clock goes back", () => {
		const motion = createTrainMotion();
		motion.show(at(9, [train(2)]));
		expect(motion.show(null)).toEqual([]);
		motion.show(at(9, [train(2)]));
		expect(front(motion.show(at(1, [train(7)])))).toBe(7);
	});
});
