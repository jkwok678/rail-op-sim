/**
 * RailOS track pieces (TrackUnit.cpp `TFixedTrackArray`) and how each maps to
 * one of our track kinds and subtypes.
 *
 * Pieces are matched to our subtypes by their links, never by name, so the
 * mapping cannot drift from the art tables.
 */

import type { TrackKind } from "../track/track-data";
import { getLinksForSubtype, getRails } from "../track/track-data";
import { SUBTYPE_SCHEMAS, type SubtypeOf } from "../track/track-schema";

/** Four RailOS compass codes per SpeedTag (`-1` where unused). */
type LinkRow = readonly [number, number, number, number];

/** Links per SpeedTag, as compass codes (1 NW … 9 SE, 5 unused). */
// biome-ignore format: rows follow RailOS's TFixedTrackArray groups
const LINKS: readonly LinkRow[] = [
	[-1, -1, -1, -1],
	[4, 6, -1, -1], [2, 8, -1, -1], [6, 8, -1, -1], [4, 8, -1, -1], [2, 6, -1, -1], [2, 4, -1, -1],
	[4, 6, 4, 2], [6, 4, 6, 2], [4, 6, 4, 8], [6, 4, 6, 8], [8, 2, 8, 4], [8, 2, 8, 6], [2, 8, 2, 4], [2, 8, 2, 6],
	[4, 6, 2, 8], [1, 9, 3, 7],
	[-1, -1, -1, -1],
	[3, 7, -1, -1], [1, 9, -1, -1], [7, 6, -1, -1], [4, 9, -1, -1], [1, 6, -1, -1], [4, 3, -1, -1], [3, 8, -1, -1], [1, 8, -1, -1], [2, 9, -1, -1], [2, 7, -1, -1],
	[4, 6, 4, 3], [6, 4, 6, 1], [4, 6, 4, 9], [6, 4, 6, 7], [8, 2, 8, 1], [8, 2, 8, 3], [2, 8, 2, 7], [2, 8, 2, 9],
	[9, 1, 9, 2], [7, 3, 7, 2], [3, 7, 3, 8], [1, 9, 1, 8], [9, 1, 9, 4], [7, 3, 7, 6], [3, 7, 3, 4], [1, 9, 1, 6],
	[1, 9, 2, 8], [2, 8, 3, 7], [4, 6, 3, 7], [1, 9, 4, 6],
	[2, 8, 4, 6], [4, 6, 2, 8], [3, 7, 1, 9], [1, 9, 3, 7], [2, 8, 1, 9], [2, 8, 3, 7], [3, 7, 2, 8], [1, 9, 2, 8], [4, 6, 3, 7], [4, 6, 1, 9], [1, 9, 4, 6], [3, 7, 4, 6],
	[4, 6, -1, -1], [6, 4, -1, -1], [8, 2, -1, -1], [2, 8, -1, -1], [1, 9, -1, -1], [3, 7, -1, -1], [7, 3, -1, -1], [9, 1, -1, -1],
	[4, 6, -1, -1], [4, 6, -1, -1], [2, 8, -1, -1], [2, 8, -1, -1], [1, 9, -1, -1], [3, 7, -1, -1], [3, 7, -1, -1], [1, 9, -1, -1],
	[-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1], [-1, -1, -1, -1],
	[4, 6, -1, -1], [6, 4, -1, -1], [8, 2, -1, -1], [2, 8, -1, -1], [1, 9, -1, -1], [3, 7, -1, -1], [7, 3, -1, -1], [9, 1, -1, -1],
	[4, 6, -1, -1], [6, 4, -1, -1], [8, 2, -1, -1], [2, 8, -1, -1], [1, 9, -1, -1], [3, 7, -1, -1], [7, 3, -1, -1], [9, 1, -1, -1],
	[-1, -1, -1, -1],
	...Array.from({ length: 28 }, (): LinkRow => [-1, -1, -1, -1]),
	[4, 6, -1, -1], [4, 6, -1, -1], [2, 8, -1, -1], [2, 8, -1, -1],
	[4, 6, -1, -1], [2, 8, -1, -1],
	[-1, -1, -1, -1],
	[8, 1, 8, 3], [4, 3, 4, 9], [2, 9, 2, 7], [6, 7, 6, 1], [9, 4, 9, 2], [7, 2, 7, 6], [1, 6, 1, 8], [3, 8, 3, 4],
	[3, 7, -1, -1], [3, 7, -1, -1], [1, 9, -1, -1], [1, 9, -1, -1],
	[-1, -1, -1, -1],
	[4, 6, -1, -1], [2, 8, -1, -1],
];

if (LINKS.length !== 147) throw new Error(`LINKS has ${LINKS.length} rows`);

/** The {@link LINKS} row for `tag`; throws for a tag outside the table. */
export function linksOfTag(tag: number): LinkRow {
	const row = LINKS[tag];
	if (!row) throw new RangeError(`unknown RailOS tag ${tag}`);
	return row;
}

/** Which of a signal's two links carries the signal: the exit it protects. */
export const SIGNAL_END: Readonly<Record<number, 0 | 1>> = {
	68: 1,
	69: 0,
	70: 0,
	71: 1,
	72: 0,
	73: 0,
	74: 1,
	75: 1,
};

export type Piece =
	| "simple"
	| "points"
	| "crossover"
	| "bridge"
	| "buffers"
	| "signal"
	| "platform"
	| "continuation"
	| "gap"
	| "concourse"
	| "parapet"
	| "arrow"
	| "footbridge"
	| "named"
	| "levelCrossing"
	| "unused";

const PIECE_RANGES: readonly (readonly [number, number, Piece])[] = [
	[1, 6, "simple"],
	[7, 14, "points"],
	[15, 16, "crossover"],
	[18, 27, "simple"],
	[28, 43, "points"],
	[44, 47, "crossover"],
	[48, 59, "bridge"],
	[60, 67, "buffers"],
	[68, 75, "signal"],
	[76, 79, "platform"],
	[80, 87, "continuation"],
	[88, 95, "gap"],
	[96, 96, "concourse"],
	[97, 124, "parapet"],
	[125, 128, "arrow"],
	[129, 130, "footbridge"],
	[131, 131, "named"],
	[132, 139, "points"],
	[140, 143, "arrow"],
	[144, 144, "levelCrossing"],
	[145, 146, "footbridge"],
];

export function pieceOf(tag: number): Piece {
	for (const [lo, hi, piece] of PIECE_RANGES) {
		if (tag >= lo && tag <= hi) return piece;
	}
	return "unused";
}

const COMPASS_OFFSETS: readonly (readonly [number, number])[] = [
	[0, 0],
	[-1, -1],
	[0, -1],
	[1, -1],
	[-1, 0],
	[0, 0],
	[1, 0],
	[-1, 1],
	[0, 1],
	[1, 1],
];

/** RailOS compass code (screen y down) → our link index (+Y up). */
export function linkOf(compass: number): number {
	const offset = COMPASS_OFFSETS[compass];
	if (!offset) throw new RangeError(`unknown RailOS compass code ${compass}`);
	const [dx, dyScreen] = offset;
	const dy = -dyScreen;
	return (1 - dy) * 3 + (dx + 1);
}

/** The links a piece uses, as our link indices. */
export const linksOf = (tag: number): number[] =>
	linksOfTag(tag)
		.filter((l) => l > 0)
		.map(linkOf);

/** why: derived from the schemas so the import cannot list a subtype the factory would refuse. */
export const SUBTYPES: { readonly [K in TrackKind]: readonly SubtypeOf<K>[] } =
	{
		straight: SUBTYPE_SCHEMAS.straight.options,
		directed: SUBTYPE_SCHEMAS.directed.options,
		curved: SUBTYPE_SCHEMAS.curved.options,
		linked: SUBTYPE_SCHEMAS.linked.options,
		exit: SUBTYPE_SCHEMAS.exit.options,
		buffer: SUBTYPE_SCHEMAS.buffer.options,
		signal: SUBTYPE_SCHEMAS.signal.options,
		bridgeUnderpass: SUBTYPE_SCHEMAS.bridgeUnderpass.options,
		switch: SUBTYPE_SCHEMAS.switch.options,
		crossover: SUBTYPE_SCHEMAS.crossover.options,
		flyover: SUBTYPE_SCHEMAS.flyover.options,
	};

const sameSet = (a: number[], b: number[]): boolean =>
	a.length === b.length && a.every((x) => b.includes(x));

export const pairKey = (a: number, b: number): string =>
	a < b ? `${a}-${b}` : `${b}-${a}`;

export function subtypeByLinks(
	kind: TrackKind,
	links: number[],
): string | null {
	return (
		SUBTYPES[kind].find((s) => sameSet(getLinksForSubtype(kind, s), links)) ??
		null
	);
}

/** A switch whose two rails are exactly the RailOS piece's two paths. */
export function switchSubtype(tag: number): string | null {
	const [a, b, cc, d] = linksOfTag(tag);
	const want = [
		pairKey(linkOf(a), linkOf(b)),
		pairKey(linkOf(cc), linkOf(d)),
	].sort();
	return (
		SUBTYPES.switch.find((s) => {
			const rails = getRails("switch", s)
				.map((r) => pairKey(r.a, r.b))
				.sort();
			return rails.length === 2 && rails[0] === want[0] && rails[1] === want[1];
		}) ?? null
	);
}
