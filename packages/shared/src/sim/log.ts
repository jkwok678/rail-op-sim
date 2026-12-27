import { formatSimTime } from "../railway/timetable/time";
import type { Counters, LogLevel, LogLine } from "./types";

function clockText(time: number): string {
	return formatSimTime(time, true);
}

/** why: whole minutes, truncated toward zero, so 59 seconds late is still on time. */
function minutesLate(now: number, booked: number): number {
	return Math.trunc((now - booked) / 60);
}

function latenessText(mins: number): string {
	if (mins === 0) return " on time";
	const n = Math.abs(mins);
	const unit = n === 1 ? "minute" : "minutes";
	return ` ${n} ${unit} ${mins > 0 ? "late" : "early"}`;
}

/** why: how RailOS flags a line it also shows on screen. `true` is a `W` action, and `"reminder"` one the player chose. */
export type LineMark = boolean | "reminder";

export type TimedKind = "arrival" | "pass" | "departure" | "exit";

const COUNTED: Record<
	TimedKind,
	{
		onTime: keyof Counters;
		late: keyof Counters;
		early: keyof Counters;
		lateMins: keyof Counters;
		earlyMins: keyof Counters | null;
	}
> = {
	arrival: {
		onTime: "onTimeArrivals",
		late: "lateArrivals",
		early: "earlyArrivals",
		lateMins: "totLateArrMins",
		earlyMins: "totEarlyArrMins",
	},
	pass: {
		onTime: "onTimePasses",
		late: "latePasses",
		early: "earlyPasses",
		lateMins: "totLatePassMins",
		earlyMins: "totEarlyPassMins",
	},
	// why: a train cannot leave early, so an early departure counts as on time.
	departure: {
		onTime: "onTimeDeps",
		late: "lateDeps",
		early: "onTimeDeps",
		lateMins: "totLateDepMins",
		earlyMins: null,
	},
	exit: {
		onTime: "onTimeExits",
		late: "lateExits",
		early: "earlyExits",
		lateMins: "totLateExitMins",
		earlyMins: "totEarlyExitMins",
	},
};

export class PerformanceLog {
	readonly lines: LogLine[] = [];

	constructor(private readonly counters: Counters) {}

	private add(
		time: number,
		level: LogLevel,
		text: string,
		screen: string | null,
		reminder = false,
	): void {
		const prefix = reminder
			? " REMINDER:"
			: level === "error"
				? " ERROR:"
				: level === "warning"
					? " WARNING:"
					: ":";
		const line: LogLine = {
			time,
			level,
			text: `${clockText(time)}${prefix} ${text}`,
		};
		// why: the on-screen text never carries the level word, as in RailOS `Display->WarningLog`.
		if (screen !== null) line.screen = `${clockText(time)}: ${screen}`;
		this.lines.push(line);
	}

	/** why: RailOS turns the normal line of a `W` action into a warning, rather than adding a second. A `W` line is also shown on screen. */
	info(time: number, text: string, mark: LineMark = false): void {
		this.addMarked(time, text, mark);
	}

	/** why: RailOS `LogAction` writes `REMINDER:` for a chosen action, counts nothing differently, and shows it on screen like a warning. */
	private addMarked(time: number, text: string, mark: LineMark): void {
		if (mark === "reminder") this.add(time, "info", text, text, true);
		else this.add(time, mark ? "warning" : "info", text, mark ? text : null);
	}

	/** why: a warning RailOS keeps in the log only. */
	warning(time: number, text: string): void {
		this.add(time, "warning", text, null);
	}

	/** why: a line RailOS also sends to `Display->WarningLog`, which is the one place the player is told while the map is in view. */
	warningOnScreen(time: number, text: string): void {
		this.add(time, "warning", text, text);
	}

	error(time: number, text: string): void {
		this.add(time, "error", text, null);
	}

	/** why: as `warningOnScreen`, for a RailOS line that is an error in the log but still shown on screen. */
	errorOnScreen(time: number, text: string): void {
		this.add(time, "error", text, text);
	}

	/** why: for a line whose words on screen are not the ones in the log. */
	shown(time: number, level: LogLevel, text: string, screen: string): void {
		this.add(time, level, text, screen);
	}

	timed(
		time: number,
		booked: number,
		text: string,
		kind: TimedKind,
		mark: LineMark = false,
	): number {
		const mins = minutesLate(time, booked);
		this.count(kind, mins);
		this.addMarked(time, `${text}${latenessText(mins)}`, mark);
		return mins;
	}

	private count(kind: TimedKind, mins: number): void {
		const fields = COUNTED[kind];
		const c = this.counters;
		if (mins === 0) c[fields.onTime]++;
		else if (mins > 0) c[fields.late]++;
		else c[fields.early]++;
		c[fields.lateMins] += Math.max(0, mins);
		if (fields.earlyMins) c[fields.earlyMins] += Math.max(0, -mins);
	}
}
