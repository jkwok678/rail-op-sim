import type { PerformanceLog } from "./log";
import type { CommandResult, SimState } from "./types";

export interface Announcement {
	level: "info" | "warning";
	text: string;
	/** why: RailOS shortens some lines on screen, such as a delay without its reason. */
	screen?: string;
	/** why: the message box often words the same thing differently. */
	message?: string;
}

/** why: RailOS stops the clock while a message box is open, so the engine takes no steps until each one is closed. */
export function isHeld(state: SimState): boolean {
	return state.messages.length > 0;
}

/** why: one event is told in three places, and doing it here keeps them from drifting apart. */
export function announce(
	{ state, log }: { state: SimState; log: PerformanceLog },
	{ level, text, screen = text, message = text }: Announcement,
): void {
	log.shown(state.time, level, text, screen);
	state.messages.push({ id: state.nextMessageId++, text: message });
}

/** why: named by id, so a double click cannot close the next message unread. */
export function acknowledge(state: SimState, id: number): CommandResult {
	const at = state.messages.findIndex((m) => m.id === id);
	if (at < 0) return { ok: false, message: "That message is already closed." };
	state.messages.splice(at, 1);
	return { ok: true };
}
