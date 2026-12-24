import type { Cell } from "@rail-op-sim/shared";
import { issueIndex } from "#/lib/trackProblems";
import type { TrackStatus } from "#/store/editor-store";

export interface ConnectivityPill {
	label: string;
	color: string;
}

type FaultCount =
	| "dangling"
	| "unpairedLinked"
	| "unnamed"
	| "undirected"
	| "brokenRoutes";

const plural = (n: number, one: string, many: string): string =>
	n === 1 ? one : many;

/** why: listed in the order the pill names them. */
const FAULTS: [FaultCount, (n: number) => string][] = [
	["dangling", (n) => `${n} with open ends`],
	["unpairedLinked", (n) => `${n} unpaired ${plural(n, "portal", "portals")}`],
	["unnamed", (n) => `${n} unnamed`],
	["undirected", (n) => `${n} without ${plural(n, "direction", "directions")}`],
	["brokenRoutes", (n) => `${n} broken ${plural(n, "route", "routes")}`],
];

function whereLabel(issues: readonly Cell[], shown: Cell | null): string {
	const at = issueIndex(issues, shown);
	const cell = issues[Math.max(at, 0)];
	if (!cell) return "";
	const place = `(${cell.gx}, ${cell.gy})`;
	return at < 0
		? ` · first at ${place}`
		: ` · place ${at + 1} of ${issues.length} at ${place}`;
}

/** why: kept out of the layout so the wording is testable without rendering, and the layout needs no pixi. */
export function describeConnectivity(
	status: TrackStatus | null,
	shown: Cell | null = null,
): ConnectivityPill {
	if (!status) return { label: "Loading…", color: "bg-muted-foreground" };
	const { total, issues } = status;
	if (total === 0) return { label: "No tracks", color: "bg-muted-foreground" };

	const tracks = `${total} ${plural(total, "track", "tracks")}`;
	// why: physical joining unlocks the direction tool; lagoon is reserved for a complete railway.
	if (status.complete) {
		return { label: `${tracks} · complete`, color: "bg-lagoon" };
	}

	const faults = FAULTS.filter(([field]) => (status[field] ?? 0) > 0).map(
		([field, phrase]) => phrase(status[field]),
	);
	return {
		label: `${tracks} · ${faults.join(", ") || "incomplete"}${whereLabel(issues, shown)}`,
		color: "bg-amber-500",
	};
}
