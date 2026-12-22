import { useEffect } from "react";
import {
	createAutosave,
	documentsRevision,
	sameDocuments,
} from "#/lib/sessionActions";
import { after, type Cancel } from "#/lib/timers";
import { useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { useTimetableStore } from "#/store/timetable-store";
import { useWelcomeStore } from "#/store/welcome-store";

/** why: short, so a refresh seconds after an edit still keeps the session. */
export const AUTOSAVE_DEBOUNCE_MS = 1000;

/**
 * why: subscribe only after restore, or the empty boot state overwrites the
 * session being read. A change during that read wins and is saved instead.
 */
export function useAutoSave(ready: boolean): void {
	useEffect(() => {
		if (!ready) return;

		const autosave = createAutosave();
		let cancelled = false;
		let cancelTimer: Cancel | null = null;
		let dirty = false;
		const cleanups: Array<() => void> = [];

		const save = async () => {
			cancelTimer?.();
			cancelTimer = null;
			if (!dirty) return;
			dirty = false;
			let written = false;
			try {
				written = await autosave.save();
				if (!written) {
					console.warn("useAutoSave: no session storage to write to");
				}
			} catch (err) {
				console.warn("useAutoSave: autosave failed", err);
			}
			const { setAutosave, autosave: last } = useEditorStore.getState();
			if (written) {
				setAutosave({ lastSavedAt: Date.now(), error: false });
			} else {
				// why: still unsaved, so the next hide or close tries again.
				dirty = true;
				setAutosave({ lastSavedAt: last.lastSavedAt, error: true });
			}
		};

		const schedule = () => {
			dirty = true;
			cancelTimer?.();
			cancelTimer = after(AUTOSAVE_DEBOUNCE_MS, () => void save());
		};

		const onVisibilityChange = () => {
			if (document.visibilityState === "hidden") void save();
		};
		const onPageHide = () => void save();

		const before = documentsRevision();
		const pristine = () => sameDocuments(before, documentsRevision());

		void autosave.restore(pristine).then((restored) => {
			if (cancelled) return;
			// why: a change during the read is not saved yet, and a restore that did not apply must not count as one.
			if (!restored && !pristine()) schedule();
			useWelcomeStore.getState().setBooted(restored);
			cleanups.push(
				useEditorStore.subscribe((state, prev) => {
					if (
						state.historyRevision !== prev.historyRevision ||
						state.saveFormat !== prev.saveFormat
					) {
						schedule();
					}
				}),
				useTimetableStore.subscribe((state, prev) => {
					if (state.timetable !== prev.timetable) schedule();
				}),
				useModeStore.subscribe((state, prev) => {
					if (state.mode !== prev.mode) schedule();
				}),
				useOperateStore.subscribe((state, prev) => {
					if (
						state.snapshot !== prev.snapshot ||
						state.status !== prev.status
					) {
						schedule();
					}
				}),
			);
			window.addEventListener("pagehide", onPageHide);
			document.addEventListener("visibilitychange", onVisibilityChange);
			cleanups.push(() => {
				window.removeEventListener("pagehide", onPageHide);
				document.removeEventListener("visibilitychange", onVisibilityChange);
			});
		});

		return () => {
			cancelled = true;
			cancelTimer?.();
			for (const cleanup of cleanups) cleanup();
		};
	}, [ready]);
}
