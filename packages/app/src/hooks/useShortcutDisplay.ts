import { useHydrated } from "#/hooks/useHydrated";
import {
	isPlatformDependent,
	type ShortcutId,
	shortcutDisplay,
	shortcutKeys,
} from "#/lib/shortcuts";

/** why: empty until hydrated, so a platform-dependent key is not server-rendered as the wrong badge. */
export function useShortcutKeys(id: ShortcutId): string[] {
	const mounted = useHydrated();
	if (isPlatformDependent(id) && !mounted) return [];
	return shortcutKeys(id);
}

/** why: empty until hydrated; a title cannot show a platform-dependent key before the client knows the OS. */
export function useShortcutDisplay(id: ShortcutId): string {
	const mounted = useHydrated();
	if (isPlatformDependent(id) && !mounted) return "";
	return shortcutDisplay(id);
}
