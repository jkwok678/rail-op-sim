import { plural } from "#/lib/plural";
import type { TrackStatus } from "#/store/editor-store";

/** why: directions need joined track, so whatever sets them names the fault in the way. Null when there is none. */
export function connectionProblem(status: TrackStatus | null): string | null {
	if (!status || status.total === 0) return "place some track first";
	if (status.connected) return null;
	const { dangling, unpairedLinked, issues } = status;
	const [firstIssue] = issues;
	const where = firstIssue
		? ` (first at ${firstIssue.gx}, ${firstIssue.gy})`
		: "";
	if (dangling > 0) {
		return `${dangling} ${dangling === 1 ? "track has" : "tracks have"} an open end${where}`;
	}
	if (unpairedLinked > 0) {
		return `${plural(unpairedLinked, "unpaired portal")}${where}`;
	}
	return "join the tracks first";
}
