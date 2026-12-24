import type { Cell, ConnectivityReport } from "@rail-op-sim/shared";

/** why: each cell once, as a piece can have several faults and going to it again would look like nothing happened. */
export function problemCells(report: ConnectivityReport): Cell[] {
	const cells = new Map<string, Cell>();
	const pieces = [
		...report.dangling.map((fault) => fault.track),
		...report.unpairedLinked,
		...report.unnamed,
		...report.undirected,
		...report.brokenRoutes.map((fault) => fault.track),
	];
	for (const piece of pieces) {
		const cell = { gx: piece.getLocationX(), gy: piece.getLocationY() };
		const key = `${cell.gx},${cell.gy}`;
		if (!cells.has(key)) cells.set(key, cell);
	}
	return [...cells.values()];
}

/** why: found by cell and not by place in the list, which moves as problems are fixed. */
export function issueIndex(issues: readonly Cell[], shown: Cell | null) {
	return shown
		? issues.findIndex((c) => c.gx === shown.gx && c.gy === shown.gy)
		: -1;
}

/** why: a shown one that has been fixed is not found, so this starts from the first of those left. */
export function nextIssue(
	issues: readonly Cell[],
	shown: Cell | null,
): Cell | null {
	return issues[issueIndex(issues, shown) + 1] ?? issues[0] ?? null;
}
