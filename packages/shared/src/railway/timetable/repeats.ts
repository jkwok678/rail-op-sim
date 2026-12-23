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
