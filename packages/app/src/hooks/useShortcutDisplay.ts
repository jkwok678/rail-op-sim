import { useHydrated } from "#/hooks/useHydrated";
import {
	isPlatformDependent,
	type ShortcutId,
	shortcutDisplay,
	shortcutKeys,
} from "#/lib/shortcuts";

/**
 * A shortcut's keys as separate caps, for {@link KbdGroup}. Empty while a
 * platform-dependent key is still server-rendered, which renders no badge.
 */
export function useShortcutKeys(id: ShortcutId): string[] {
	const mounted = useHydrated();
	if (isPlatformDependent(id) && !mounted) return [];
	return shortcutKeys(id);
}

/**
 * A shortcut as one string, for places that can only take text — a `title`
 * attribute, say. Returns "" while held back, which callers treat as "no hint".
 */
export function useShortcutDisplay(id: ShortcutId): string {
	const mounted = useHydrated();
	if (isPlatformDependent(id) && !mounted) return "";
	return shortcutDisplay(id);
}
