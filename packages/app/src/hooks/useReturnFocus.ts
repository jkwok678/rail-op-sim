import { useRef } from "react";

/** why: Radix only returns focus to a trigger, and a dialog opened from a store has none. */
export function useReturnFocus() {
	const openedFrom = useRef<Element | null>(null);
	return {
		onOpenAutoFocus: () => {
			openedFrom.current = document.activeElement;
		},
		onCloseAutoFocus: (e: Event) => {
			e.preventDefault();
			if (openedFrom.current instanceof HTMLElement) openedFrom.current.focus();
		},
	};
}
