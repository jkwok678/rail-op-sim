import { describe, expect, it } from "vitest";
import { ParapetType } from "../enums";
import {
	buildRly,
	type PrefDirInput,
} from "../railos/__tests__/railos-builders";
import { pieceOf } from "../railos/pieces";
import { convertRailosRailway } from "../railos/railway";
import {
	TURNS,
	type Turn,
	turnLink,
	turnParapet,
	turnTrack,
} from "../track/pieceTurns";
import { platformSlots } from "../track/platform-slots";
import {
	flyoverTopLinks,
	getDirectedFlow,
	getLinksForSubtype,
	getRails,
	signalFacingExit,
	supportsPlatforms,
	TRACK_KINDS,
	type TrackData,
} from "../track/track-data";
import { createTrackData } from "../track/track-factory";
import { SUBTYPE_SCHEMAS } from "../track/track-schema";
import { RAILOS_TURNS } from "./railos-turns.fixture";
import { defined, trackAt } from "./test-helpers";

const PIECES = TRACK_KINDS.flatMap((kind) =>
	SUBTYPE_SCHEMAS[kind].options.map((subtype) =>
		createTrackData(kind, subtype),
	),
);

/** why: only faces the piece really has, as addPlatform would never set the others. */
function withPlatforms(piece: TrackData): TrackData[] {
	const slots = platformSlots(piece.subtype);
	if (!supportsPlatforms(piece.kind) || !slots) return [piece];
	return [false, true].flatMap((first) =>
		[false, true].map((second) =>
			createTrackData(piece.kind, piece.subtype, {
				platform1: first && slots.platform1 !== null,
				platform2: second && slots.platform2 !== null,
			}),
		),
	);
}

const PIECES_WITH_PLATFORMS = PIECES.flatMap(withPlatforms);

const turnAll = (data: TrackData, ...turns: Turn[]): TrackData =>
	turns.reduce((piece, turn) => turnTrack(piece, turn).data, data);

const turnAndSort = (links: readonly number[], turn: Turn): number[] =>
	links.map((link) => turnLink(link, turn)).sort();

const railKeys = ({ kind, subtype }: TrackData, turn?: Turn) =>
	getRails(kind, subtype).map(({ a, b, secondary }) => ({
		links: (turn ? turnAndSort([a, b], turn) : [a, b].sort()).join("-"),
		secondary,
	}));

const LOOPS: Turn[][] = [
	["mirror", "mirror"],
	["flip", "flip"],
	["half", "half"],
	["right", "right", "right", "right"],
	["right", "left"],
	["left", "right"],
];

const HALVES: Turn[][] = [
	["mirror", "flip"],
	["right", "right"],
	["left", "left"],
];

describe("turnLink", () => {
	it.each<[Turn, number[]]>([
		["mirror", [2, 1, 0, 5, 4, 3, 8, 7, 6]],
		["flip", [6, 7, 8, 3, 4, 5, 0, 1, 2]],
		["right", [2, 5, 8, 1, 4, 7, 0, 3, 6]],
		["left", [6, 3, 0, 7, 4, 1, 8, 5, 2]],
		["half", [8, 7, 6, 5, 4, 3, 2, 1, 0]],
	])("%s", (turn, expected) => {
		expect(expected.map((_, link) => turnLink(link, turn))).toEqual(expected);
	});
});

describe.each(TURNS)("turnTrack %s", (turn) => {
	it("gives every piece exactly one piece of its kind, and none twice", () => {
		const turned = PIECES.map((piece) => turnTrack(piece, turn).data);
		expect(turned.map((data) => data.kind)).toEqual(PIECES.map((p) => p.kind));
		expect(new Set(turned.map((data) => data.subtype))).toEqual(
			new Set(PIECES.map((piece) => piece.subtype)),
		);
	});

	it("turns the links and rails of every piece", () => {
		for (const piece of PIECES) {
			const { data } = turnTrack(piece, turn);
			expect(
				[...getLinksForSubtype(data.kind, data.subtype)].sort(),
				piece.subtype,
			).toEqual(
				turnAndSort(getLinksForSubtype(piece.kind, piece.subtype), turn),
			);
			expect(
				railKeys(data)
					.map((r) => r.links)
					.sort(),
				piece.subtype,
			).toEqual(
				railKeys(piece, turn)
					.map((r) => r.links)
					.sort(),
			);
		}
	});

	it("says when the main rail becomes the secondary one", () => {
		for (const piece of PIECES) {
			const { data, swapsRails } = turnTrack(piece, turn);
			const expected = railKeys(piece, turn).map((rail) => ({
				...rail,
				secondary: swapsRails ? !rail.secondary : rail.secondary,
			}));
			const actual = railKeys(data);
			expect(actual, piece.subtype).toHaveLength(expected.length);
			expect(actual, piece.subtype).toEqual(expect.arrayContaining(expected));
		}
	});

	it("turns the way a signal or one-way track faces", () => {
		for (const piece of PIECES) {
			const { subtype } = turnTrack(piece, turn).data;
			const exit = signalFacingExit(piece.subtype);
			expect(signalFacingExit(subtype)).toBe(
				exit === null ? null : turnLink(exit, turn),
			);
			const flow = getDirectedFlow(piece.subtype);
			expect(getDirectedFlow(subtype)).toEqual(
				flow && {
					entry: turnLink(flow.entry, turn),
					exit: turnLink(flow.exit, turn),
				},
			);
		}
	});

	it("keeps a flyover's top track on top", () => {
		for (const piece of PIECES.filter((p) => p.kind === "flyover")) {
			const top = defined(flyoverTopLinks(piece.subtype));
			const turned = flyoverTopLinks(turnTrack(piece, turn).data.subtype);
			expect([...defined(turned)].sort()).toEqual(turnAndSort(top, turn));
		}
	});
});

describe("turnTrack", () => {
	it.each(LOOPS)(
		"gives back every piece and its platforms after %s, %s",
		(...turns) => {
			for (const piece of PIECES_WITH_PLATFORMS) {
				expect(turnAll(piece, ...turns)).toEqual(piece);
			}
		},
	);

	it.each(HALVES)("makes a half turn of %s then %s", (...turns) => {
		for (const piece of PIECES_WITH_PLATFORMS) {
			expect(turnAll(piece, ...turns)).toEqual(turnAll(piece, "half"));
		}
	});

	it("swaps the rails of some crossovers, flyovers and split points, and of nothing else", () => {
		const swapping = PIECES.filter((piece) =>
			TURNS.some((turn) => turnTrack(piece, turn).swapsRails),
		);
		expect(new Set(swapping.map((p) => p.subtype.replace(/\d+$/, "")))).toEqual(
			new Set(["CROSSOVER", "FLYOVER", "SWITCHSPLIT"]),
		);
	});

	it.each<[Turn, boolean, boolean]>([
		["mirror", true, false],
		["flip", false, true],
		["right", false, true],
		["left", true, false],
		["half", false, true],
	])("%s moves the platform above a track", (turn, platform1, platform2) => {
		const above = createTrackData("straight", "STRAIGHTH", { platform1: true });
		expect(turnTrack(above, turn).data).toMatchObject({ platform1, platform2 });
	});

	it("keeps a level crossing and an aspect", () => {
		const crossing = createTrackData("straight", "STRAIGHTH", {
			levelCrossing: true,
		});
		expect(turnTrack(crossing, "right").data).toEqual({
			...crossing,
			subtype: "STRAIGHTV",
		});
		const signal = createTrackData("signal", "SIGNALLEFT", { aspect: 2 });
		expect(turnTrack(signal, "right").data).toEqual({
			...signal,
			subtype: "SIGNALUP",
		});
	});

	it("leaves a platform on a piece with no side for one", () => {
		const diagonal = createTrackData("straight", "STRAIGHTLEFTUP", {
			platform1: true,
		});
		expect(turnTrack(diagonal, "half").data).toEqual(diagonal);
	});
});

const PARAPETS = Object.values(ParapetType);

describe("turnParapet", () => {
	const turnParapets = (type: ParapetType, turns: Turn[]) =>
		turns.reduce(turnParapet, type);

	it.each(LOOPS)("gives back every parapet after %s, %s", (...turns) => {
		expect(PARAPETS.map((type) => turnParapets(type, turns))).toEqual(PARAPETS);
	});

	it.each(HALVES)("makes a half turn of %s then %s", (...turns) => {
		expect(PARAPETS.map((type) => turnParapets(type, turns))).toEqual(
			PARAPETS.map((type) => turnParapet(type, "half")),
		);
	});
});

describe("RailOS's own tables", () => {
	const TAGS = RAILOS_TURNS.mirror.map((_, tag) => tag);
	const PARAPET_TAGS = TAGS.filter((tag) => pieceOf(tag) === "parapet");
	const NOT_TRACK = new Set([
		"unused",
		"platform",
		"concourse",
		"parapet",
		"named",
		"levelCrossing",
	]);
	const TRACK_TAGS = TAGS.filter((tag) => !NOT_TRACK.has(pieceOf(tag)));
	const RAILOS_TURN_NAMES = ["mirror", "flip", "right", "left"] as const;

	/** why: an arrow's links do not say which way it points, so these are read off RailOS's bitmaps, as [entry, exit] compass codes. */
	const ARROWS: [tag: number, entry: number, exit: number][] = [
		[125, 6, 4],
		[126, 4, 6],
		[127, 8, 2],
		[128, 2, 8],
		[140, 7, 3],
		[141, 3, 7],
		[142, 9, 1],
		[143, 1, 9],
	];
	const prefDirs: PrefDirInput[] = ARROWS.map(([tv, eLink, xLink]) => ({
		tv,
		eLink,
		xLink,
	}));

	/** why: the importer already says what each tag is, so reading a railway with one of each avoids a second list here. */
	const { map } = convertRailosRailway(
		buildRly({
			active: TRACK_TAGS.map((tag) => ({ tv: tag, tag, h: tag, v: 0 })),
			inactive: PARAPET_TAGS.map((tag) => ({ tag, h: tag, v: 0 })),
			prefDirs,
		}),
	);
	const trackOfTag = (tag: number) => trackAt(map, tag, 0).data;
	const parapetOfTag = (tag: number) =>
		defined(map.getParapetAt(tag, 0), `parapet ${tag}`).getParapetType();

	it("covers every one of our pieces", () => {
		expect(TRACK_TAGS).toHaveLength(110);
		expect(new Set(TRACK_TAGS.map((tag) => trackOfTag(tag).subtype))).toEqual(
			new Set(PIECES.map((piece) => piece.subtype)),
		);
		expect(new Set(PARAPET_TAGS.map(parapetOfTag))).toEqual(new Set(PARAPETS));
	});

	it.each(RAILOS_TURN_NAMES)("agree on all 110 track pieces: %s", (turn) => {
		for (const tag of TRACK_TAGS) {
			const turnedTag = defined(RAILOS_TURNS[turn][tag]);
			expect(turnTrack(trackOfTag(tag), turn).data, `tag ${tag}`).toEqual(
				trackOfTag(turnedTag),
			);
		}
	});

	it.each(RAILOS_TURN_NAMES)("agree on all 28 parapets: %s", (turn) => {
		for (const tag of PARAPET_TAGS) {
			const turnedTag = defined(RAILOS_TURNS[turn][tag]);
			expect(turnParapet(parapetOfTag(tag), turn), `tag ${tag}`).toBe(
				parapetOfTag(turnedTag),
			);
		}
	});

	it.each(RAILOS_TURN_NAMES)("agree on all 4 platform sides: %s", (turn) => {
		/** why: RailOS draws a platform as its own piece over the track, so each side needs a straight track that has it. */
		const sides = [
			{ platform: 76, track: 1 },
			{ platform: 77, track: 1 },
			{ platform: 78, track: 2 },
			{ platform: 79, track: 2 },
		];
		const { map: platforms } = convertRailosRailway(
			buildRly({
				active: sides.map((side) => ({
					tv: side.platform,
					tag: side.track,
					h: side.platform,
					v: 0,
				})),
				inactive: sides.map(({ platform }) => ({
					tag: platform,
					h: platform,
					v: 0,
				})),
			}),
		);
		for (const { platform } of sides) {
			const turnedTag = defined(RAILOS_TURNS[turn][platform]);
			const { data } = turnTrack(trackAt(platforms, platform, 0).data, turn);
			expect(data).toEqual(trackAt(platforms, turnedTag, 0).data);
		}
	});
});
