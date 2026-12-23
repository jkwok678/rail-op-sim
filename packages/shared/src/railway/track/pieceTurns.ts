import { recordOf } from "../../util/record-of";
import { ParapetType, Platform } from "../enums";
import { platformSlots } from "./platform-slots";
import {
	flyoverTopLinks,
	getDirectedFlow,
	getLinksForSubtype,
	getRails,
	signalFacingExit,
	TRACK_KINDS,
	type TrackData,
	type TrackKind,
	type TrackSubtypeName,
} from "./track-data";
import { SUBTYPE_SCHEMAS, trackDataSchema } from "./track-schema";

export const TURNS = ["mirror", "flip", "right", "left", "half"] as const;

/** why: named as seen on the screen: mirror swaps left and right, flip swaps up and down, right is a clockwise quarter. */
export type Turn = (typeof TURNS)[number];

export interface TurnedTrack {
	data: TrackData;
	/** why: which rail is main depends on link numbers, so a turn can make it the secondary one; speeds and lengths must then swap to stay on their rails. */
	swapsRails: boolean;
}

const LINKS_PER_ROW = 3;
const LAST = LINKS_PER_ROW - 1;

const TURN_CELL: Record<Turn, (row: number, col: number) => [number, number]> =
	{
		mirror: (row, col) => [row, LAST - col],
		flip: (row, col) => [LAST - row, col],
		right: (row, col) => [col, LAST - row],
		left: (row, col) => [LAST - col, row],
		half: (row, col) => [LAST - row, LAST - col],
	};

export function turnLink(link: number, turn: Turn): number {
	const [row, col] = TURN_CELL[turn](
		Math.floor(link / LINKS_PER_ROW),
		link % LINKS_PER_ROW,
	);
	return row * LINKS_PER_ROW + col;
}

type MapLink = (link: number) => number;

const unturned: MapLink = (link) => link;

const linkSet = (links: readonly number[], mapLink: MapLink): string =>
	links.map(mapLink).sort().join("");

/** why: a bridge and an underpass share their links, so only the word in the name tells them apart. */
const structureName = (kind: TrackKind, subtype: TrackSubtypeName): string =>
	kind === "bridgeUnderpass" ? subtype.replace(/\d+$/, "") : "";

/** why: everything that tells a piece from the others of its kind, so two pieces with the same shape are the same piece. */
function shapeOf(
	kind: TrackKind,
	subtype: TrackSubtypeName,
	mapLink: MapLink,
): string {
	const facing = signalFacingExit(subtype) ?? getDirectedFlow(subtype)?.exit;
	return [
		linkSet(getLinksForSubtype(kind, subtype), mapLink),
		getRails(kind, subtype)
			.map((rail) => linkSet([rail.a, rail.b], mapLink))
			.sort()
			.join("+"),
		facing === undefined ? "" : mapLink(facing),
		linkSet(flyoverTopLinks(subtype) ?? [], mapLink),
		structureName(kind, subtype),
	].join("|");
}

function mainRail(
	kind: TrackKind,
	subtype: TrackSubtypeName,
	mapLink: MapLink,
): string {
	const main = getRails(kind, subtype).find((rail) => !rail.secondary);
	return main ? linkSet([main.a, main.b], mapLink) : "";
}

function subtypesByShape(kind: TrackKind): Map<string, TrackSubtypeName> {
	const byShape = new Map<string, TrackSubtypeName>();
	for (const subtype of SUBTYPE_SCHEMAS[kind].options) {
		const shape = shapeOf(kind, subtype, unturned);
		const twin = byShape.get(shape);
		if (twin) throw new Error(`${subtype} has the same shape as ${twin}`);
		byShape.set(shape, subtype);
	}
	return byShape;
}

interface TurnedSubtype {
	subtype: TrackSubtypeName;
	swapsRails: boolean;
}

function turnedSubtypes(turn: Turn): Map<TrackSubtypeName, TurnedSubtype> {
	const turned = new Map<TrackSubtypeName, TurnedSubtype>();
	const mapLink: MapLink = (link) => turnLink(link, turn);
	for (const kind of TRACK_KINDS) {
		const byShape = subtypesByShape(kind);
		for (const from of SUBTYPE_SCHEMAS[kind].options) {
			const subtype = byShape.get(shapeOf(kind, from, mapLink));
			if (!subtype) throw new Error(`${from} has no piece for turn "${turn}"`);
			const swapsRails =
				mainRail(kind, from, mapLink) !== mainRail(kind, subtype, unturned);
			turned.set(from, { subtype, swapsRails });
		}
	}
	return turned;
}

const TURNED_SUBTYPES = recordOf(TURNS, turnedSubtypes);

const SIDE_LINKS: Record<Platform, number> = {
	[Platform.UP]: 1,
	[Platform.LEFT]: 3,
	[Platform.RIGHT]: 5,
	[Platform.DOWN]: 7,
};

interface PlatformFlags {
	platform1: boolean;
	platform2: boolean;
}

function turnPlatforms(
	flags: PlatformFlags,
	from: TrackSubtypeName,
	to: TrackSubtypeName,
	turn: Turn,
): PlatformFlags {
	const before = platformSlots(from);
	const after = platformSlots(to);
	// why: a map file can put a platform on a piece with no sides for one; there is nothing to turn, so it stays as it was.
	if (!before || !after) return flags;
	const turnedLinks = [
		flags.platform1 ? before.platform1 : null,
		flags.platform2 ? before.platform2 : null,
	].flatMap((side) => (side ? [turnLink(SIDE_LINKS[side], turn)] : []));
	const isFilled = (side: Platform | null) =>
		side !== null && turnedLinks.includes(SIDE_LINKS[side]);
	return {
		platform1: isFilled(after.platform1),
		platform2: isFilled(after.platform2),
	};
}

export function turnTrack(data: TrackData, turn: Turn): TurnedTrack {
	const turned = TURNED_SUBTYPES[turn].get(data.subtype);
	if (!turned) throw new Error(`Unknown track subtype: ${data.subtype}`);
	const { subtype, swapsRails } = turned;
	const platforms =
		"platform1" in data
			? turnPlatforms(data, data.subtype, subtype, turn)
			: null;
	return {
		data: trackDataSchema.parse({ ...data, ...platforms, subtype }),
		swapsRails,
	};
}

const PARAPETS = Object.values(ParapetType);

/** why: a parapet has no links to work from, so this is RailOS's table in our numbering: entry n is the number that parapet n becomes. */
const PARAPET_TURNS: Record<"mirror" | "flip" | "right", readonly number[]> = {
	mirror: [
		2, 1, 4, 3, 11, 7, 6, 9, 8, 16, 5, 13, 12, 15, 14, 10, 18, 17, 19, 20, 22,
		21, 24, 23, 28, 26, 27, 25,
	],
	flip: [
		3, 4, 1, 2, 12, 8, 9, 6, 7, 17, 13, 5, 11, 15, 14, 18, 10, 16, 19, 20, 23,
		24, 21, 22, 25, 27, 26, 28,
	],
	right: [
		11, 13, 5, 12, 2, 16, 18, 10, 17, 7, 4, 1, 3, 15, 14, 9, 6, 8, 20, 19, 22,
		24, 21, 23, 26, 28, 25, 27,
	],
};

function parapetAt(index: number | undefined): ParapetType {
	const parapet = index === undefined ? undefined : PARAPETS[index];
	if (!parapet) throw new Error(`No parapet at index ${index}`);
	return parapet;
}

export function turnParapet(type: ParapetType, turn: Turn): ParapetType {
	if (turn === "half") return turnParapet(turnParapet(type, "mirror"), "flip");
	const index = PARAPETS.indexOf(type);
	if (turn === "left") return parapetAt(PARAPET_TURNS.right.indexOf(index + 1));
	const number = PARAPET_TURNS[turn][index];
	return parapetAt(number === undefined ? undefined : number - 1);
}
