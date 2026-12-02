import { useCallback, useSyncExternalStore } from "react";

const STORAGE_KEY = "theme";

type Theme = "light" | "dark";

function readTheme(): Theme {
	if (typeof window === "undefined") return "light";
	let stored: string | null = null;
	try {
		stored = localStorage.getItem(STORAGE_KEY);
	} catch {
		stored = null;
	}
	if (stored === "dark" || stored === "light") return stored;
	if (typeof window.matchMedia !== "function") return "light";
	return window.matchMedia("(prefers-color-scheme: dark)").matches
		? "dark"
		: "light";
}

function applyTheme(theme: Theme): void {
	if (typeof document === "undefined") return;
	document.documentElement.classList.toggle("dark", theme === "dark");
	try {
		localStorage.setItem(STORAGE_KEY, theme);
	} catch {
		return;
	}
}

let theme: Theme | undefined;
const listeners = new Set<() => void>();

function getTheme(): Theme {
	if (listeners.size === 0 || theme === undefined) theme = readTheme();
	return theme ?? "light";
}

function getServerTheme(): Theme {
	return "light";
}

function subscribe(listener: () => void): () => void {
	const first = listeners.size === 0;
	listeners.add(listener);
	if (first) {
		theme = readTheme();
		applyTheme(theme);
	}
	return () => {
		listeners.delete(listener);
	};
}

function setTheme(next: Theme): void {
	theme = next;
	applyTheme(next);
	for (const listener of listeners) listener();
}

export function useTheme() {
	const current = useSyncExternalStore(subscribe, getTheme, getServerTheme);
	const toggle = useCallback(() => {
		setTheme(current === "light" ? "dark" : "light");
	}, [current]);
	return { theme: current, toggle } as const;
}
