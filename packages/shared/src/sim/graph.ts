/**
 * why: built once when operation starts and never changed. The editor's map is
 * keyed by coordinates and mutable; lies, aspects, routes and occupancy live
 * in the sim state, keyed by node.
 */

import type { Map_ } from "../railway/map/map";
import {
	expectedEntryOnNeighbor,
	neighborThroughLink,
} from "../railway/map/map-connectivity";
import type { Cell } from "../railway/timetable/types";
import type { PreferredDirection, Track } from "../railway/track/track";
import {
	getLinksForSubtype,
	getRails,
	type Rail,
	signalFacingExit,
	type TrackKind,
} from "../railway/track/track-data";

export type NodeId = number;

/** why: nine neighbour slots, RailOS links 0–8, packed per node in `RailGraph.next`. */
export const LINKS_PER_NODE = 9;

/** why: a dead-end cell's own path is not an index into `rails`. */
const OWN_PATH_RAIL = -1;

export interface Seg {
	node: NodeId;
	entry: number;
	exit: number;
}

export interface Step {
	node: NodeId;
	entry: number;
}

export interface GraphPath {
	entry: number;
	exit: number;
	lengthM: number;
	speedKmh: number;
	/** why: an index into `GraphNode.rails`, or `OWN_PATH_RAIL` for a dead-end cell. */
	rail: number;
}

export interface GraphNode {
	id: NodeId;
	cell: Cell;
	kind: TrackKind;
	subtype: string;
	rails: Rail[];
	paths: GraphPath[];
	/** why: the rail a switch lies on with no route set, so a trailing move still has a way out. */
	defaultLie: number;
	signalExit: number | null;
	/** why: 0 when this node is not a signal; otherwise how many aspects it can show. */
	signalAspects: number;
	deadEnd: number | null;
	location: string | null;
	preferred: readonly PreferredDirection[];
	/**
	 * why: one key per rail. Two trains may share a cell only on a flyover,
	 * whose rails are grade separated; everywhere else the whole cell is one key.
	 */
	occKeys: number[];
	crossing: number | null;
}

/**
 * why: RailOS links parallel crossings whose cells touch, and their barriers
 * move together. `nodes` runs top to bottom, then left to right.
 */
export interface LevelCrossing {
	nodes: NodeId[];
}

export interface RailGraph {
	nodes: GraphNode[];
	/** why: keyed by `cellKey`, `gx,gy`, so a cell lookup does not scan the nodes. */
	byCell: ReadonlyMap<string, NodeId>;
	locations: ReadonlyMap<string, NodeId[]>;
	/** why: null where the link runs off the railway. Stride is `LINKS_PER_NODE`. */
	next: (Step | null)[];
	crossings: LevelCrossing[];
	/**
	 * why: two diagonals can cross at the corner between four cells and share
	 * none of them, so each has a key of its own. The two keys differ only in
	 * their last bit. Laid out like `next`, and null at every other link.
	 */
	diagonals: (number | null)[];
}

/** why: an id from another graph is a programming error, not an empty cell. */
export function nodeOf(graph: RailGraph, id: NodeId): GraphNode {
	const node = graph.nodes[id];
	if (!node) throw new RangeError(`node ${id} is not in this graph`);
	return node;
}

export const cellKey = (cell: Cell): string => `${cell.gx},${cell.gy}`;

export function stepFrom(
	graph: RailGraph,
	node: NodeId,
	link: number,
): Step | null {
	return graph.next[node * LINKS_PER_NODE + link] ?? null;
}

export function nodeAt(graph: RailGraph, cell: Cell): NodeId | null {
	return graph.byCell.get(cellKey(cell)) ?? null;
}

export function pathOf(graph: RailGraph, seg: Seg): GraphPath | undefined {
	return nodeOf(graph, seg.node).paths.find(
		(p) => p.entry === seg.entry && p.exit === seg.exit,
	);
}

export function segLength(graph: RailGraph, seg: Seg): number {
	return pathOf(graph, seg)?.lengthM ?? 0;
}

export function occKeyOf(graph: RailGraph, seg: Seg): number {
	const node = nodeOf(graph, seg.node);
	const path = pathOf(graph, seg);
	const key = node.occKeys[Math.max(0, path?.rail ?? 0)];
	if (key === undefined)
		throw new RangeError(`node ${node.id} has no such rail`);
	return key;
}

const NO_KEYS: readonly number[] = [];

/**
 * why: the crossed diagonals this track touches. Almost no track touches one,
 * and this runs for every held segment on every step, so that case allocates
 * nothing.
 */
export function diagonalKeysOf(graph: RailGraph, seg: Seg): readonly number[] {
	const at = seg.node * LINKS_PER_NODE;
	const entry = graph.diagonals[at + seg.entry] ?? null;
	const exit = graph.diagonals[at + seg.exit] ?? null;
	if (entry === null) return exit === null ? NO_KEYS : [exit];
	return exit === null ? [entry] : [entry, exit];
}

export const crossingDiagonal = (key: number): number => key ^ 1;

export function isFacingSignal(graph: RailGraph, seg: Seg): boolean {
	return nodeOf(graph, seg.node).signalExit === seg.exit;
}

export function leavesMap(graph: RailGraph, seg: Seg): boolean {
	const node = nodeOf(graph, seg.node);
	return node.kind === "exit" && node.deadEnd === seg.exit;
}

export function endsAtBuffers(graph: RailGraph, seg: Seg): boolean {
	const node = nodeOf(graph, seg.node);
	return node.kind === "buffer" && node.deadEnd === seg.exit;
}

/** why: the map is only read. Operation must not mutate the editor's document. */
export function buildGraph(map: Map_): RailGraph {
	const tracks: Track[] = [];
	map.forEachTrack((t) => {
		tracks.push(t);
	});
	const step = map.getImageSize();
	const cellOf = (t: Track): Cell => ({
		gx: t.getLocationX() / step,
		gy: t.getLocationY() / step,
	});
	tracks.sort((a, b) => {
		const ca = cellOf(a);
		const cb = cellOf(b);
		return ca.gy - cb.gy || ca.gx - cb.gx;
	});

	const ids = new Map<Track, NodeId>();
	tracks.forEach((t, i) => {
		ids.set(t, i);
	});

	const nodes = tracks.map((t, i) => buildNode(t, i, cellOf(t)));
	const byCell = new Map<string, NodeId>();
	const locations = new Map<string, NodeId[]>();
	for (const node of nodes) {
		byCell.set(cellKey(node.cell), node.id);
		if (node.location) {
			const list = locations.get(node.location) ?? [];
			list.push(node.id);
			locations.set(node.location, list);
		}
	}

	const next: (Step | null)[] = new Array(nodes.length * LINKS_PER_NODE).fill(
		null,
	);
	tracks.forEach((track, id) => {
		for (let link = 0; link <= 8; link++) {
			if (link === 4) continue;
			if (!track.getLinkAt(link) && !track.isTerminusDeadEnd(link)) continue;
			next[id * LINKS_PER_NODE + link] = resolveStep(map, track, link, ids);
		}
	});

	const crossings = groupCrossings(
		nodes,
		byCell,
		(id) => tracks[id]?.hasLevelCrossing() === true,
	);

	const diagonals = findCrossedDiagonals(nodes, byCell, next);

	return { nodes, byCell, locations, next, crossings, diagonals };
}

const UP_LEFT = 0;
const UP_RIGHT = 2;

function findCrossedDiagonals(
	nodes: readonly GraphNode[],
	byCell: ReadonlyMap<string, NodeId>,
	next: readonly (Step | null)[],
): (number | null)[] {
	const keys: (number | null)[] = next.map(() => null);
	/** why: linked track is joined to its pair, not to the cell its open side faces. */
	const joined = (
		from: Cell,
		link: number,
		to: Cell,
	): [number, number] | null => {
		const a = byCell.get(cellKey(from));
		const b = byCell.get(cellKey(to));
		if (a === undefined || b === undefined) return null;
		const slot = a * LINKS_PER_NODE + link;
		if (next[slot]?.node !== b || nodes[a]?.deadEnd === link) return null;
		return [slot, b * LINKS_PER_NODE + (8 - link)];
	};
	// why: past every rail's own key, and even, so that a pair differs only in its last bit.
	let key = nodes.length * 2;
	for (const { cell } of nodes) {
		const { gx, gy } = cell;
		const right = { gx: gx + 1, gy };
		const above = { gx, gy: gy + 1 };
		const rising = joined(cell, UP_RIGHT, { gx: gx + 1, gy: gy + 1 });
		const falling = joined(right, UP_LEFT, above);
		if (!rising || !falling) continue;
		for (const slot of rising) keys[slot] = key;
		for (const slot of falling) keys[slot] = crossingDiagonal(key);
		key += 2;
	}
	return keys;
}

/**
 * why: the road runs below a horizontal track and to the right of a vertical
 * one. A diagonal crossing has no neighbour, so it stands alone.
 */
function roadNeighbour(subtype: string, cell: Cell): Cell | null {
	if (subtype === "STRAIGHTH") return { gx: cell.gx, gy: cell.gy + 1 };
	if (subtype === "STRAIGHTV") return { gx: cell.gx + 1, gy: cell.gy };
	return null;
}

/**
 * why: nodes are sorted top to bottom, then left to right, so walking the road
 * from the first cell of a crossing finds the rest in order.
 */
function groupCrossings(
	nodes: GraphNode[],
	byCell: ReadonlyMap<string, NodeId>,
	hasCrossing: (id: NodeId) => boolean,
): LevelCrossing[] {
	const crossings: LevelCrossing[] = [];
	for (const node of nodes) {
		if (!hasCrossing(node.id) || node.crossing !== null) continue;
		const members = [node.id];
		node.crossing = crossings.length;
		for (
			let cell = roadNeighbour(node.subtype, node.cell);
			cell;
			cell = roadNeighbour(node.subtype, cell)
		) {
			const id = byCell.get(cellKey(cell));
			if (id === undefined || !hasCrossing(id)) break;
			const member = nodes[id];
			if (!member || member.subtype !== node.subtype) break;
			member.crossing = crossings.length;
			members.push(id);
		}
		crossings.push({ nodes: members });
	}
	return crossings;
}

function resolveStep(
	map: Map_,
	track: Track,
	link: number,
	ids: ReadonlyMap<Track, NodeId>,
): Step | null {
	const neighbour = neighborThroughLink(map, track, link);
	if (!neighbour) return null;
	const entry = expectedEntryOnNeighbor(track, link, neighbour);
	if (entry === null) return null;
	const reachable =
		neighbour.getLinkAt(entry) || neighbour.isTerminusDeadEnd(entry);
	const id = ids.get(neighbour);
	if (!reachable || id === undefined) return null;
	return { node: id, entry };
}

function buildNode(track: Track, id: NodeId, cell: Cell): GraphNode {
	const { kind, subtype } = track.data;
	const rails = getRails(kind, subtype);
	const deadEnd = deadEndOf(track);
	const paths = pathsOf(track, rails, deadEnd);
	const main = rails.findIndex((r) => !r.secondary);
	const occKeys =
		kind === "flyover" ? rails.map((_, r) => id * 2 + r) : [id * 2, id * 2];
	return {
		id,
		cell,
		kind,
		subtype,
		rails,
		paths,
		defaultLie: Math.max(0, main),
		signalExit: kind === "signal" ? signalFacingExit(subtype) : null,
		signalAspects: Math.max(0, track.getAspect()),
		deadEnd,
		location: locationOf(track),
		preferred: track.getPreferredDirections(),
		occKeys,
		crossing: null,
	};
}

function deadEndOf(track: Track): number | null {
	const links = getLinksForSubtype(track.data.kind, track.data.subtype);
	const [link] = links;
	if (links.length !== 1 || link === undefined) return null;
	return track.isTerminusDeadEnd(8 - link) ? 8 - link : null;
}

function pathsOf(
	track: Track,
	rails: readonly Rail[],
	deadEnd: number | null,
): GraphPath[] {
	const main = {
		lengthM: track.getTrackMainLength(),
		speedKmh: track.getTrackMainSpeed(),
	};
	const secondary = {
		lengthM: track.getTrackSecondaryLength(),
		speedKmh: track.getTrackSecondarySpeed(),
	};
	if (deadEnd !== null) {
		const only = 8 - deadEnd;
		return [
			{ entry: only, exit: deadEnd, ...main, rail: OWN_PATH_RAIL },
			{ entry: deadEnd, exit: only, ...main, rail: OWN_PATH_RAIL },
		];
	}
	return rails.flatMap((r, i) => {
		const figures = r.secondary ? secondary : main;
		return [
			{ entry: r.a, exit: r.b, ...figures, rail: i },
			{ entry: r.b, exit: r.a, ...figures, rail: i },
		];
	});
}

/**
 * why: the same reading as `getLocationNames`, so a service booked to a label
 * finds the cells that label names.
 */
function locationOf(track: Track): string | null {
	if (!track.hasPlatform() && !track.hasLinkedNamedLocation()) return null;
	const name =
		track.getText()?.getReadableText().trim() ||
		track.getLinkedNamedLocation()?.getText()?.getReadableText().trim();
	return name || null;
}
