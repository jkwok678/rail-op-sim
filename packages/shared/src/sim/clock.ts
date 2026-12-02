import { isOneOf } from "../util/is-one-of";
import type { RunState } from "./types";

/**
 * why: seconds of timetable time per step. The engine never reads a wall
 * clock, so the same session plays out identically at any speed and frame rate.
 */
export const SIM_DT = 0.1;

/** why: ordered slowest first, so stepping the clock moves exactly one rung. */
export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8, 16] as const;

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
