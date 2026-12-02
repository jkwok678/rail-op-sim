import { MinHeap } from "../../util/min-heap";
import { Concourse, type NamedElement, NamedLocation } from "../element";
import { type PreferredDirection, Track } from "../track/track";
import { getDirectedFlow, isTraversableLinkPair } from "../track/track-data";
import type { Map_ } from "./map";

export type PreferredDirectionIssueReason =
	| "not-traversable"
	| "no-neighbor"
	| "no-reciprocal"
	| "no-continuation";

export interface PreferredDirectionIssue {
	track: Track;
	pair: PreferredDirection;
	reason: PreferredDirectionIssueReason;
}

/** why: RailOS numbers the 3×3 neighbourhood row-major from the top-left, and stores link 4 as the cell centre so it never joins a neighbour. */
const CELL_CENTRE_LINK = 4;

const TOP_LEFT: [number, number] = [-1, 1];
const TOP: [number, number] = [0, 1];
const TOP_RIGHT: [number, number] = [1, 1];
const LEFT: [number, number] = [-1, 0];
const CELL_CENTRE: [number, number] = [0, 0];
const RIGHT: [number, number] = [1, 0];
const BOTTOM_LEFT: [number, number] = [-1, -1];
const BOTTOM: [number, number] = [0, -1];
const BOTTOM_RIGHT: [number, number] = [1, -1];

export const LINK_OFFSETS: readonly [number, number][] = [
	TOP_LEFT,
	TOP,
	TOP_RIGHT,
	LEFT,
	CELL_CENTRE,
	RIGHT,
	BOTTOM_LEFT,
	BOTTOM,
	BOTTOM_RIGHT,
];

function isCellCentreLink(link: number): boolean {
	return link === CELL_CENTRE_LINK;
}

function reciprocalLink(link: number): number {
	return 8 - link;
}

/** why: the start track has no entry link, and -1 cannot collide with links 0–8. */
const START_TRACK_ENTRY = -1;

/** why: a link outside 0–8 is not a RailOS neighbour slot, so callers get a RangeError rather than undefined. */
export function linkOffset(link: number): readonly [number, number] {
	const offset = LINK_OFFSETS[link];
	if (!offset) throw new RangeError(`link ${link} is not 0–8`);
	return offset;
}

export interface DanglingLink {
	track: Track;
	/** why: occupancy is not a join — an H straight beside a V straight has no reciprocal link. */
	links: number[];
}

export interface ConnectivityReport {
	total: number;
	/** why: an empty map is not connected, and naming or preferred directions are a separate flag. */
	connected: boolean;
	complete: boolean;
	dangling: DanglingLink[];
	unpairedLinked: Track[];
	unnamed: NamedElement[];
	undirected: Track[];
	brokenRoutes: PreferredDirectionIssue[];
}

/** why: this does not short-circuit, so the UI can point at the first offender rather than only a boolean. */
export function getConnectivityReport(map: Map_): ConnectivityReport {
	map.makeTrackList();
	const trackList: Track[] = map.getTrackList();
	const grid = map.getImageSize();

	const dangling: DanglingLink[] = [];
	for (const track of trackList) {
		const cx = track.getLocationX();
		const cy = track.getLocationY();
		const links: number[] = [];

		for (let link = 0; link <= 8; link++) {
			if (isCellCentreLink(link)) continue;
			if (!track.getLinkAt(link)) continue;
			if (!isActiveLinkJoined(map, link, grid, cx, cy)) {
				links.push(link);
			}
		}
		if (links.length > 0) dangling.push({ track, links });
	}

	const unpairedLinked = findUnpairedLinkedTracks(map);
	const unnamed = collectUnnamedElements(map);
	const undirected = collectUndirectedTracks(map);
	const brokenRoutes = collectPreferredDirectionIssues(map);
	const connected =
		trackList.length > 0 &&
		dangling.length === 0 &&
		unpairedLinked.length === 0;

	return {
		total: trackList.length,
		connected,
		complete:
			connected &&
			unnamed.length === 0 &&
			undirected.length === 0 &&
			brokenRoutes.length === 0,
		dangling,
		unpairedLinked,
		unnamed,
		undirected,
		brokenRoutes,
	};
}

export function isRailwayComplete(map: Map_): boolean {
	return getConnectivityReport(map).complete;
}

export function elementNeedsName(el: NamedElement): boolean {
	if (el instanceof NamedLocation || el instanceof Concourse) return true;
	if (el instanceof Track) {
		return el.data.kind === "bridgeUnderpass" || el.hasPlatform();
	}
	return false;
}

function collectUnnamedElements(map: Map_): NamedElement[] {
	const unnamed: NamedElement[] = [];
	for (const el of map.getNamedLocationList()) {
		if (!el.getNamed()) unnamed.push(el);
	}
	for (const el of map.getConcourseList()) {
		if (!el.getNamed()) unnamed.push(el);
	}
	map.forEachTrack((track) => {
		if (elementNeedsName(track) && !track.getNamed()) unnamed.push(track);
	});
	return unnamed;
}

function collectUndirectedTracks(map: Map_): Track[] {
	const undirected: Track[] = [];
	map.forEachTrack((track) => {
		if (!track.hasPreferredDirection()) undirected.push(track);
	});
	return undirected;
}

export function checkAllTracksConnected(map: Map_): boolean {
	const report = getConnectivityReport(map);

	if (report.total === 0) {
		map.getOnMessage()?.("error", "There are zero tracks stored.");
		return false;
	}

	return report.connected;
}

/** why: railway-dot-exe fills ConnLinkPos only when the neighbour exposes the reciprocal edge, so an H beside a V is not joined. */
function isActiveLinkJoined(
	map: Map_,
	link: number,
	step: number,
	cx: number,
	cy: number,
): boolean {
	const [dx, dy] = linkOffset(link);
	const neighbor = map.getTrackAt(cx + dx * step, cy + dy * step);
	return neighbor?.getLinkAt(reciprocalLink(link)) === true;
}

export interface LinkedTrackPair {
	a: Track;
	b: Track;
}

export interface LinkedTrackReport {
	total: number;
	paired: number;
	unpaired: number;
	allPaired: boolean;
	pairedPairs: LinkedTrackPair[];
	unpairedTracks: Track[];
}

export function findAllLinkedTracks(map: Map_): Track[] {
	return map.getTracksOfKind("linked");
}

export function findUnpairedLinkedTracks(map: Map_): Track[] {
	return findAllLinkedTracks(map).filter((t) => !t.isLinked());
}

export function getLinkedTrackPairs(map: Map_): LinkedTrackPair[] {
	const linked = findAllLinkedTracks(map);
	const pairs: LinkedTrackPair[] = [];

	// why: each pair is stored on both tracks, so found marks the partner already emitted.
	for (const t of linked) t.setFound(false);
	for (const t of linked) {
		if (t.getFound()) continue;
		const partner = t.getOtherLinkedTrack();
		if (partner) {
			pairs.push({ a: t, b: partner });
			t.setFound(true);
			partner.setFound(true);
		}
	}
	for (const t of linked) t.setFound(false);

	return pairs;
}

export function getLinkedTrackReport(map: Map_): LinkedTrackReport {
	const allLinked = findAllLinkedTracks(map);
	const pairs = getLinkedTrackPairs(map);
	const unpairedTracks = findUnpairedLinkedTracks(map);
	return {
		total: allLinked.length,
		paired: pairs.length * 2,
		unpaired: unpairedTracks.length,
		allPaired: unpairedTracks.length === 0,
		pairedPairs: pairs,
		unpairedTracks,
	};
}

export interface PathOptions {
	/** why: section selection is direction-agnostic; preferred directions record an actual travel direction. */
	respectOneWay?: boolean;
}

interface PathNode {
	track: Track;
	entry: number | null;
	prev: PathNode | null;
	steps: number;
	bends: number;
}

function settlePathNode(
	settled: Map<Track, Set<number>>,
	node: PathNode,
): boolean {
	let entries = settled.get(node.track);
	if (entries === undefined) {
		entries = new Set();
		settled.set(node.track, entries);
	}
	const key = node.entry ?? START_TRACK_ENTRY;
	if (entries.has(key)) return false;
	entries.add(key);
	node.track.setFound(true);
	return true;
}

function canEnterTrack(
	track: Track,
	entry: number,
	respectOneWay: boolean | undefined,
): boolean {
	if (!track.getLinkAt(entry) && !track.isTerminusDeadEnd(entry)) {
		return false;
	}
	if (!respectOneWay || track.data.kind !== "directed") return true;
	const flow = getDirectedFlow(track.data.subtype);
	return flow === null || entry === flow.entry;
}

function canLeaveNode(
	node: PathNode,
	exit: number,
	respectOneWay: boolean | undefined,
): boolean {
	return (
		node.entry === null ||
		isTraversableLinkPair(
			node.track.data.kind,
			node.track.data.subtype,
			node.entry,
			exit,
			respectOneWay,
		)
	);
}

function stepToNode(
	from: PathNode,
	exit: number,
	track: Track,
	entry: number,
): PathNode {
	return {
		track,
		entry,
		prev: from,
		steps: from.steps + 1,
		bends:
			from.bends + (from.entry === null || from.entry + exit === 8 ? 0 : 1),
	};
}

function expandPathNeighbors(
	map: Map_,
	current: PathNode,
	step: number,
	opts: PathOptions,
	settled: Map<Track, Set<number>>,
	queue: MinHeap<PathNode>,
): void {
	const cx = current.track.getLocationX();
	const cy = current.track.getLocationY();

	for (let link = 0; link <= 8; link++) {
		if (isCellCentreLink(link)) continue;
		if (
			!current.track.getLinkAt(link) ||
			!canLeaveNode(current, link, opts.respectOneWay)
		) {
			continue;
		}
		const [dx, dy] = linkOffset(link);
		const neighbor = map.getTrackAt(cx + dx * step, cy + dy * step);
		const entry = reciprocalLink(link);
		if (!neighbor || !canEnterTrack(neighbor, entry, opts.respectOneWay)) {
			continue;
		}
		if (settled.get(neighbor)?.has(entry)) continue;
		queue.push(stepToNode(current, link, neighbor, entry));
	}
}

function expandPortalHop(
	current: PathNode,
	opts: PathOptions,
	settled: Map<Track, Set<number>>,
	queue: MinHeap<PathNode>,
): void {
	// why: a portal hop leaves by this mouth and arrives by the partner's; the same mouth both ways is a U-turn and is rejected.
	const partner = current.track.getOtherLinkedTrack();
	const mouth = portalMouthLink(current.track);
	const partnerMouth = partner ? portalMouthLink(partner) : null;
	if (!partner || mouth === null || partnerMouth === null) return;
	if (
		!canLeaveNode(current, mouth, opts.respectOneWay) ||
		!canEnterTrack(partner, partnerMouth, opts.respectOneWay) ||
		settled.get(partner)?.has(partnerMouth)
	) {
		return;
	}
	queue.push(stepToNode(current, mouth, partner, partnerMouth));
}

function reconstructTrackPath(goal: PathNode): Track[] {
	const path: Track[] = [];
	for (let node: PathNode | null = goal; node !== null; node = node.prev) {
		path.push(node.track);
	}
	path.reverse();
	return path;
}

/** why: fewest tracks, then fewest bends, so a route runs straight through points instead of around a loop. */
export function findPathBetween(
	map: Map_,
	start: Track,
	end: Track,
	opts: PathOptions = {},
): Track[] | null {
	if (start === end) return [start];

	map.makeTrackList();
	const trackList = map.getTrackList();
	for (const t of trackList) t.setFound(false);

	// why: a one-way start can only be left by its arrow, so the seed is that entry rather than unconstrained.
	const startEntry =
		opts.respectOneWay && start.data.kind === "directed"
			? (getDirectedFlow(start.data.subtype)?.entry ?? null)
			: null;

	const settled = new Map<Track, Set<number>>();
	const step = map.getImageSize();
	const queue = new MinHeap<PathNode>((a, b) =>
		a.steps !== b.steps ? a.steps < b.steps : a.bends < b.bends,
	);
	queue.push({
		track: start,
		entry: startEntry,
		prev: null,
		steps: 0,
		bends: 0,
	});

	let goal: PathNode | null = null;
	for (let current = queue.pop(); current; current = queue.pop()) {
		if (current.track === end) {
			goal = current;
			break;
		}
		if (!settlePathNode(settled, current)) continue;
		expandPathNeighbors(map, current, step, opts, settled, queue);
		expandPortalHop(current, opts, settled, queue);
	}

	// why: found is shared with link pairing, and an early goal exit would otherwise leave flags set.
	for (const t of trackList) t.setFound(false);

	return goal ? reconstructTrackPath(goal) : null;
}

/** why: the centre is the unused cell-centre link, and a non-integer offset would truncate into a real link. */
export function linkIndexForOffset(dx: number, dy: number): number | null {
	if (!Number.isInteger(dx) || !Number.isInteger(dy)) return null;
	if (dx < -1 || dx > 1 || dy < -1 || dy > 1) return null;
	if (dx === 0 && dy === 0) return null;
	return (1 - dy) * 3 + (dx + 1);
}

/** why: railway-dot-exe directs a PrefDir endpoint from the opposite slot; a portal is not a terminus, so it stays unset. */
function endpointOtherLink(track: Track, known: number): number | null {
	const active: number[] = [];
	for (let link = 0; link <= 8; link++) {
		if (isCellCentreLink(link)) continue;
		if (track.getLinkAt(link)) active.push(link);
	}
	if (active.length === 2) return active.find((l) => l !== known) ?? null;
	if (active.length === 1) {
		if (track.data.kind === "linked") return null;
		return reciprocalLink(known);
	}
	const partners = active.filter(
		(l) =>
			l !== known &&
			isTraversableLinkPair(track.data.kind, track.data.subtype, known, l),
	);
	return partners.length === 1 ? (partners[0] ?? null) : null;
}

export interface PreferredDirectionResult {
	path: Track[];
	applied: number;
	unassigned: number;
	/** why: nothing was written, so the caller keeps the gesture open until the user clicks past the switch. */
	facingSwitchEndpoint: boolean;
}

export function setPreferredDirectionsAlongPath(
	map: Map_,
	start: Track,
	end: Track,
): PreferredDirectionResult | null {
	const path = findPathBetween(map, start, end, { respectOneWay: true });
	if (path === null) return null;

	const legs = resolvePathDirections(map, path);
	const facingSwitchEndpoint =
		path.length > 1 &&
		((legs[0] === null && path[0]?.data.kind === "switch") ||
			(legs.at(-1) === null && path.at(-1)?.data.kind === "switch"));
	if (facingSwitchEndpoint) {
		return {
			path,
			applied: 0,
			unassigned: path.length,
			facingSwitchEndpoint: true,
		};
	}

	let applied = 0;
	let unassigned = 0;

	for (const [i, track] of path.entries()) {
		const leg = legs[i];
		if (leg && track.addPreferredDirection(leg.entry, leg.exit)) {
			applied++;
		} else {
			unassigned++;
		}
	}

	return { path, applied, unassigned, facingSwitchEndpoint: false };
}

export interface PreferredDirectionRemovalResult {
	path: Track[];
	removed: number;
	untouched: number;
}

/** why: a two-way stretch is one route, so either direction clears both, while a crossing spur stays. */
export function clearPreferredDirectionsAlongPath(
	map: Map_,
	start: Track,
	end: Track,
): PreferredDirectionRemovalResult | null {
	const path = findPathBetween(map, start, end, { respectOneWay: true });
	if (path === null) return null;

	const legs = resolvePathDirections(map, path);
	let removed = 0;
	let untouched = 0;

	for (const [i, track] of path.entries()) {
		const leg = legs[i];
		const forward = leg
			? track.removePreferredDirection(leg.entry, leg.exit)
			: false;
		const backward = leg
			? track.removePreferredDirection(leg.exit, leg.entry)
			: false;
		if (forward || backward) removed++;
		else untouched++;
	}

	return { path, removed, untouched };
}

/** why: the UI previews the exact legs a gesture will change, not whole cells — a switch spur is not on the route. */
export function resolvePathDirections(
	map: Map_,
	path: readonly Track[],
): (PreferredDirection | null)[] {
	const step = map.getImageSize();

	const linkToward = (from: Track, to: Track): number | null => {
		if (from.getOtherLinkedTrack() === to) return portalMouthLink(from);
		const dx = (to.getLocationX() - from.getLocationX()) / step;
		const dy = (to.getLocationY() - from.getLocationY()) / step;
		return linkIndexForOffset(dx, dy);
	};

	return path.map((track, i) => {
		const prev = i > 0 ? path[i - 1] : null;
		const next = i < path.length - 1 ? path[i + 1] : null;

		let entry: number | null;
		let exit: number | null;

		if (prev && next) {
			entry = linkToward(track, prev);
			exit = linkToward(track, next);
		} else if (next) {
			exit = linkToward(track, next);
			entry = exit === null ? null : endpointOtherLink(track, exit);
		} else if (prev) {
			entry = linkToward(track, prev);
			exit = entry === null ? null : endpointOtherLink(track, entry);
		} else {
			return null;
		}

		if (entry === null || exit === null) return null;
		return { entry, exit };
	});
}

export function portalMouthLink(track: Track): number | null {
	if (track.data.kind !== "linked") return null;
	for (let link = 0; link <= 8; link++) {
		if (isCellCentreLink(link)) continue;
		if (track.isTerminusDeadEnd(link)) return link;
	}
	return null;
}

export function neighborThroughLink(
	map: Map_,
	track: Track,
	link: number,
): Track | null {
	if (track.isTerminusDeadEnd(link)) {
		return track.data.kind === "linked" ? track.getOtherLinkedTrack() : null;
	}
	const step = map.getImageSize();
	const [dx, dy] = linkOffset(link);
	return map.getTrackAt(
		track.getLocationX() + dx * step,
		track.getLocationY() + dy * step,
	);
}

export function expectedEntryOnNeighbor(
	track: Track,
	link: number,
	neighbor: Track,
): number | null {
	if (track.isTerminusDeadEnd(link) && track.data.kind === "linked") {
		return portalMouthLink(neighbor);
	}
	return reciprocalLink(link);
}

function portalDirectionIssue(
	track: Track,
	leaving: boolean,
): PreferredDirectionIssueReason | null {
	if (track.data.kind !== "linked") return null;
	const partner = track.getOtherLinkedTrack();
	const mouth = partner ? portalMouthLink(partner) : null;
	if (!partner || mouth === null) return "no-neighbor";
	// why: a portal mouth must continue on the partner; that is the only way a route crosses the hop.
	const continues = partner
		.getPreferredDirections()
		.some((p) => (leaving ? p.entry === mouth : p.exit === mouth));
	return continues ? null : "no-continuation";
}

function neighborDirectionIssue(
	map: Map_,
	track: Track,
	pair: PreferredDirection,
	link: number,
): PreferredDirectionIssueReason | null {
	const neighbor = neighborThroughLink(map, track, link);
	if (!neighbor) return "no-neighbor";
	const recip = expectedEntryOnNeighbor(track, link, neighbor);
	if (recip === null || !neighbor.getLinkAt(recip)) return "no-reciprocal";
	// why: a neighbour with no directions of its own is an unfinished route, not a broken one.
	if (!neighbor.hasPreferredDirection()) return null;

	const carries = (leaving: boolean): boolean =>
		neighbor
			.getPreferredDirections()
			.some((p) => (leaving ? p.entry === recip : p.exit === recip));
	if (carries(link === pair.exit)) return null;

	// why: RailOS lets a two-way stretch end against a one-way neighbour when another pair on this cell still crosses.
	const crossed = track
		.getPreferredDirections()
		.some(
			(q) =>
				(q.entry !== pair.entry || q.exit !== pair.exit) &&
				((q.exit === link && carries(true)) ||
					(q.entry === link && carries(false))),
		);
	return crossed ? null : "no-continuation";
}

export function preferredDirectionIssue(
	map: Map_,
	track: Track,
	pair: PreferredDirection,
): PreferredDirectionIssueReason | null {
	const usable = (link: number): boolean =>
		track.getLinkAt(link) || track.isTerminusDeadEnd(link);
	if (!usable(pair.entry) || !usable(pair.exit)) return "not-traversable";
	if (
		!isTraversableLinkPair(
			track.data.kind,
			track.data.subtype,
			pair.entry,
			pair.exit,
			true,
		)
	) {
		return "not-traversable";
	}

	for (const link of [pair.entry, pair.exit]) {
		const issue = track.isTerminusDeadEnd(link)
			? portalDirectionIssue(track, link === pair.exit)
			: neighborDirectionIssue(map, track, pair, link);
		if (issue !== null) return issue;
	}
	return null;
}

export function collectPreferredDirectionIssues(
	map: Map_,
): PreferredDirectionIssue[] {
	const issues: PreferredDirectionIssue[] = [];
	map.forEachTrack((track) => {
		for (const pair of track.getPreferredDirections()) {
			const reason = preferredDirectionIssue(map, track, pair);
			if (reason) issues.push({ track, pair, reason });
		}
	});
	return issues;
}

/** why: a pair into empty space, a missing reciprocal, or a portal with no continuation must not survive an edit or a reload. */
export function revalidatePreferredDirections(map: Map_): number {
	let pruned = 0;
	// why: dropping one portal mouth can orphan its partner, so keep passing until a pass removes nothing.
	for (;;) {
		const doomed: { track: Track; pair: PreferredDirection }[] = [];
		map.forEachTrack((track) => {
			for (const pair of track.getPreferredDirections()) {
				if (preferredDirectionIssue(map, track, pair) !== null) {
					doomed.push({ track, pair });
				}
			}
		});
		if (doomed.length === 0) break;
		let removedThisPass = 0;
		for (const { track, pair } of doomed) {
			if (track.removePreferredDirection(pair.entry, pair.exit)) {
				removedThisPass++;
			}
		}
		if (removedThisPass === 0) break;
		pruned += removedThisPass;
	}
	return pruned;
}
