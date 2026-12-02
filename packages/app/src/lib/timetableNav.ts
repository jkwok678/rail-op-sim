/** why: pure, so wrap-around and "skip the current row" test without a keyboard. */

export interface IssuePlace {
	serviceRef?: string;
	/** why: absent when the problem is the service itself, not one of its actions. */
	actionIndex?: number;
}

export interface NavTarget {
	serviceRef: string | null;
	actionIndex: number | null;
}

/**
 * why: wraps, so the list is a loop. One service already selected has nowhere
 * to go; a selection that names a service no longer in the list counts as none.
 */
export function stepService(
	refs: readonly string[],
	selected: string | null,
	direction: 1 | -1,
): string | null {
	if (refs.length === 0) return null;
	const index = selected === null ? -1 : refs.indexOf(selected);
	if (index === -1) return (direction === 1 ? refs[0] : refs.at(-1)) ?? null;
	if (refs.length === 1) return null;
	return refs[(index + direction + refs.length) % refs.length] ?? null;
}

/**
 * why: scoped to the selected service, because that is the list on screen.
 * With nothing selected the key may change service. The current row is skipped
 * and the search wraps.
 */
export function nextIssueTarget(
	issues: readonly IssuePlace[],
	selectedService: string | null,
	selectedAction: number | null,
): NavTarget | null {
	const scoped =
		selectedService === null
			? issues
			: issues.filter((issue) => issue.serviceRef === selectedService);
	if (scoped.length === 0) return null;

	const here = (issue: IssuePlace): boolean =>
		(issue.serviceRef ?? null) === selectedService &&
		(issue.actionIndex ?? null) === selectedAction;

	// why: prefer a problem further down. Falling off the end wraps.
	const later = scoped.find((issue) => {
		if (here(issue)) return false;
		if (selectedService !== null && issue.serviceRef === selectedService) {
			const at = issue.actionIndex ?? -1;
			return selectedAction === null || at > selectedAction;
		}
		return true;
	});
	const chosen = later ?? scoped.find((issue) => !here(issue));
	if (!chosen) return null;
	return {
		serviceRef: chosen.serviceRef ?? null,
		actionIndex: chosen.actionIndex ?? null,
	};
}

/** why: null at either end and when nothing is selected, matching the disabled buttons. */
export function moveActionTo(
	count: number,
	index: number | null,
	direction: -1 | 1,
): number | null {
	if (index === null) return null;
	const to = index + direction;
	if (to < 0 || to >= count) return null;
	return to;
}
