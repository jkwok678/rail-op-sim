import { useSyncExternalStore } from "react";

function subscribeHydration(): () => void {
	return () => {};
}

function hydrated(): boolean {
	return true;
}

function notHydrated(): boolean {
	return false;
}

export function useHydrated(): boolean {
	return useSyncExternalStore(subscribeHydration, hydrated, notHydrated);
}
