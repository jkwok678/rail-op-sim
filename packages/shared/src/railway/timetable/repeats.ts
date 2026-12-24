import type { Service } from "./types";

/** why: `intervalMinutes` is minutes and the clock is seconds. */
export function repeatOffset(service: Service, repeat: number): number {
	return repeat * (service.repeat?.intervalMinutes ?? 0) * 60;
}

/**
 * why: RailOS advances the last two digits of the four-character headcode,
 * wrapping at 100, and leaves the ref unchanged when those digits are not a number.
 */
export function repeatHeadcode(service: Service, repeat: number): string {
	const headcode = service.ref.slice(-4);
	const step = (service.repeat?.headcodeIncrement ?? 0) * repeat;
	const tail = Number.parseInt(headcode.slice(-2), 10);
	if (step === 0 || Number.isNaN(tail)) return headcode;
	return headcode.slice(0, -2) + String((tail + step) % 100).padStart(2, "0");
}

/** why: linked services meet run by run, so one with other repeats, or none, leaves some runs without a partner. */
export const repeatsAlike = (a: Service, b: Service): boolean =>
	a.repeat?.intervalMinutes === b.repeat?.intervalMinutes &&
	a.repeat?.headcodeIncrement === b.repeat?.headcodeIncrement &&
	a.repeat?.count === b.repeat?.count;
