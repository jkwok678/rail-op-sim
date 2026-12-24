import type { PlacedEntry, ServiceRef } from "@rail-op-sim/shared";

/** why: one entry at most is selected, so a service and a comment never are together. */
export interface EntrySelection {
	selectedServiceRef: ServiceRef | null;
	/** why: a comment has no name of its own, so it goes by its place among the comments. */
	selectedCommentIndex: number | null;
}

export interface TimetableSelection extends EntrySelection {
	selectedActionIndex: number | null;
}

export function selectionOf(
	entry: PlacedEntry | undefined,
): TimetableSelection {
	return {
		selectedServiceRef: entry?.kind === "service" ? entry.service.ref : null,
		selectedCommentIndex: entry?.kind === "comment" ? entry.at : null,
		selectedActionIndex: null,
	};
}

export const isSelected = (
	entry: PlacedEntry,
	{ selectedServiceRef, selectedCommentIndex }: EntrySelection,
): boolean =>
	entry.kind === "service"
		? entry.service.ref === selectedServiceRef
		: entry.at === selectedCommentIndex;
