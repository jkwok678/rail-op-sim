/**
 * why: whole seconds since 00:00 on day one, and not wrapped at a day, so an
 * overnight arrival stays greater than its departure. Wrapping would make
 * "arrives before it departs" look like "arrives the next morning".
 */
export type SimTime = number;

/** why: the wall-clock face wraps here; a `SimTime` value does not. */
export const SECONDS_PER_DAY = 24 * 60 * 60;

export class InvalidTimeError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "InvalidTimeError";
	}
}

/**
 * why: hours past 23 are carried, not wrapped, so `25:10` stays the next day's
 * 01:10 and a timetable's times stay in order.
 */
export function parseSimTime(text: string): SimTime {
	const match = /^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?$/.exec(text.trim());
	if (!match) {
		throw new InvalidTimeError(
			`"${text}" is not a time — expected HH:MM or HH:MM:SS.`,
		);
	}
	const hours = Number(match[1]);
	const minutes = Number(match[2]);
	const seconds = match[3] ? Number(match[3]) : 0;
	return hours * 3600 + minutes * 60 + seconds;
}

/** why: live input is incomplete, so a bad string is `null` rather than a throw. */
export function tryParseSimTime(text: string): SimTime | null {
	try {
		return parseSimTime(text);
	} catch {
		return null;
	}
}

/**
 * why: hours keep counting past 24 so the text round-trips through
 * `parseSimTime`. A station clock uses `formatWallClock`.
 */
export function formatSimTime(time: SimTime, withSeconds = false): string {
	const total = Math.max(0, Math.round(time));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const seconds = total % 60;
	const hh = String(hours).padStart(2, "0");
	const mm = String(minutes).padStart(2, "0");
	if (!withSeconds) return `${hh}:${mm}`;
	return `${hh}:${mm}:${String(seconds).padStart(2, "0")}`;
}

/** why: a station clock has no memory of the day, so 25:10 reads as 01:10. */
export function formatWallClock(time: SimTime, withSeconds = false): string {
	const wrapped =
		((time % SECONDS_PER_DAY) + SECONDS_PER_DAY) % SECONDS_PER_DAY;
	return formatSimTime(wrapped, withSeconds);
}

/** why: 0 is the timetable's first day. */
export function dayOffset(time: SimTime): number {
	return Math.floor(time / SECONDS_PER_DAY);
}

export function formatDuration(seconds: number): string {
	const total = Math.max(0, Math.round(seconds));
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const secs = total % 60;
	if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
	if (minutes > 0) return secs > 0 ? `${minutes}m ${secs}s` : `${minutes}m`;
	return `${secs}s`;
}
