import { isOneOf } from "../util/is-one-of";
import type { RunState } from "./types";

/**
 * why: seconds of timetable time per step. The engine never reads a wall
 * clock, so the same session plays out identically at any speed and frame rate.
 */
export const SIM_DT = 0.1;

/** why: ordered slowest first, so stepping the clock moves exactly one rung. */
export const SPEEDS = [0.0625, 0.125, 0.25, 0.5, 1, 2, 4, 8, 16] as const;

export function stepSpeed(speed: number, direction: 1 | -1): number {
	const i = SPEEDS.findIndex((s) => s >= speed);
	const at = i === -1 ? SPEEDS.length - 1 : i;
	const next = Math.min(SPEEDS.length - 1, Math.max(0, at + direction));
	return SPEEDS[next] ?? speed;
}

export function isSpeed(speed: number): boolean {
	return isOneOf(SPEEDS, speed);
}

export function afterRun(run: RunState): RunState | null {
	return run === "running" ? null : "running";
}

export function afterPause(run: RunState): RunState | null {
	return run === "running" ? "paused" : null;
}

/** why: RailOS adds its +1m, +10m and +1h buttons up, so any whole number of minutes forward is a jump. */
export function isJumpMinutes(minutes: number): boolean {
	return Number.isSafeInteger(minutes) && minutes > 0;
}

/** why: RailOS enables the clock adjust panel only in PreStart or Paused (`InterfaceUnit.cpp:9436-9445`). */
export function canJumpClock(run: RunState): boolean {
	return run !== "running";
}
