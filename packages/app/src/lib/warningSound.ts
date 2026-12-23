import { useEditorStore } from "#/store/editor-store";

/** why: RailOS `Display->WarningLog` calls `Beep(1000, 200)` three times (DisplayUnit.cpp:539). */
const BEEP_HZ = 1000;
const BEEP_SECONDS = 0.2;
const BEEPS = 3;
/** why: Windows `Beep` leaves a hair of silence between calls, which keeps three tones from running into one. */
const GAP_SECONDS = 0.05;
const RAMP_SECONDS = 0.01;
const LEVEL = 0.15;

let context: AudioContext | null = null;
/** why: the audio clock time the last beeps end, so warnings in the next moments do not pile up on them. */
let busyUntil = 0;

/** why: created on first use, since a page without audio or without a gesture yet must still load and run. */
function audio(): AudioContext | null {
	if (context) return context;
	try {
		if (typeof AudioContext === "undefined") return null;
		context = new AudioContext();
		return context;
	} catch {
		return null;
	}
}

/** why: browsers keep audio suspended until the player has acted, so Run and the like call this. Never throws. */
export function primeWarningSound(): void {
	const ctx = audio();
	if (ctx?.state !== "suspended") return;
	try {
		ctx.resume().catch(() => {});
	} catch {
		// why: a context that cannot resume leaves the warnings silent, which is all a missing sound card would do.
	}
}

/** why: scheduled on the audio clock, so three tones need no timers. Several warnings in one batch call this once. */
export function beepForWarnings(): void {
	if (!useEditorStore.getState().warningSound) return;
	const ctx = audio();
	if (ctx?.state !== "running") return;
	const start = ctx.currentTime;
	if (start < busyUntil) return;
	try {
		for (let i = 0; i < BEEPS; i++) {
			const at = start + i * (BEEP_SECONDS + GAP_SECONDS);
			const tone = ctx.createOscillator();
			const gain = ctx.createGain();
			tone.frequency.value = BEEP_HZ;
			gain.gain.setValueAtTime(0, at);
			gain.gain.linearRampToValueAtTime(LEVEL, at + RAMP_SECONDS);
			gain.gain.setValueAtTime(LEVEL, at + BEEP_SECONDS - RAMP_SECONDS);
			gain.gain.linearRampToValueAtTime(0, at + BEEP_SECONDS);
			tone.connect(gain).connect(ctx.destination);
			tone.start(at);
			tone.stop(at + BEEP_SECONDS);
		}
		busyUntil = start + BEEPS * (BEEP_SECONDS + GAP_SECONDS);
	} catch {
		// why: a context that has closed or broken stays silent rather than stopping the clock.
	}
}
