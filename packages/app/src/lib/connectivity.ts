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

/** why: kept out of the layout so the wording is testable without rendering, and the layout needs no pixi. */
export function describeConnectivity(
	status: TrackStatus | null,
): ConnectivityPill {
	if (!status) return { label: "Loading…", color: "bg-muted-foreground" };
	const { total, firstIssue } = status;
	if (total === 0) return { label: "No tracks", color: "bg-muted-foreground" };

	const tracks = `${total} ${plural(total, "track", "tracks")}`;
	// why: physical joining unlocks the direction tool; lagoon is reserved for a complete railway.
	if (status.complete) {
		return { label: `${tracks} · complete`, color: "bg-lagoon" };
	}

	const faults = FAULTS.filter(([field]) => (status[field] ?? 0) > 0).map(
		([field, phrase]) => phrase(status[field]),
	);
	const where = firstIssue
		? ` · first at (${firstIssue.gx}, ${firstIssue.gy})`
		: "";
	return {
		label: `${tracks} · ${faults.join(", ") || "incomplete"}${where}`,
		color: "bg-amber-500",
	};
}
