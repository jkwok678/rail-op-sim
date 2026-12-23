import { describe, expect, it } from "vitest";
import { snapToStep } from "#/lib/pixelStep";

describe("snapToStep", () => {
	it.each([
		[null, 21.3],
		[1, 22],
		[2, 20],
		[4, 24],
		[8, 16],
		[16, 32],
	] as const)("with a step of %s puts 21.3 at %s", (step, expected) => {
		expect(snapToStep(21.3, step, 0)).toBe(expected);
	});

	it("counts from the origin, on both sides of it", () => {
		expect(snapToStep(-3, 16, -16)).toBe(-16);
		expect(snapToStep(-40, 16, -16)).toBe(-48);
	});
});
