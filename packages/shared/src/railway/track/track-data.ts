import { isOneOf } from "../../util/is-one-of";
import type {
	BridgeUnderpassType,
	BufferType,
	CrossoverType,
	CurvedType,
	DirectedType,
	ExitType,
	FlyoverType,
	LinkedType,
	SignalType,
	StraightType,
	SwitchType,
} from "../enums";

export type TrackData =
	| {
			kind: "straight";
			subtype: StraightType;
			platform1: boolean;
			platform2: boolean;
			levelCrossing: boolean;
	  }
	| {
			kind: "directed";
			subtype: DirectedType;
			platform1: boolean;
			platform2: boolean;
	  }
	| { kind: "curved"; subtype: CurvedType }
	| {
			kind: "linked";
			subtype: LinkedType;
	  }
	| { kind: "exit"; subtype: ExitType }
	| {
			kind: "buffer";
			subtype: BufferType;
			platform1: boolean;
			platform2: boolean;
	  }
	| {
			kind: "signal";
			subtype: SignalType;
			aspect: number;
			platform1: boolean;
			platform2: boolean;
	  }
	| {
			kind: "bridgeUnderpass";
			subtype: BridgeUnderpassType;
			platform1: boolean;
			platform2: boolean;
	  }
	| {
			kind: "switch";
			subtype: SwitchType;
			platform1: boolean;
			platform2: boolean;
	  }
	| { kind: "crossover"; subtype: CrossoverType }
	| { kind: "flyover"; subtype: FlyoverType };

export type TrackKind = TrackData["kind"];

function exactTrackKinds<const T extends readonly TrackKind[]>(
	keys: T,
	..._proof: [TrackKind] extends [T[number]] ? [] : [never]
): T {
	return keys;
}

export const TRACK_KINDS = exactTrackKinds([
	"straight",
	"directed",
	"curved",
	"linked",
	"exit",
	"buffer",
	"signal",
	"bridgeUnderpass",
	"switch",
	"crossover",
	"flyover",
]);

export function isTrackKind(kind: string): kind is TrackKind {
	return isOneOf(TRACK_KINDS, kind);
}

/** why: a template type so both enum members and their string literals are accepted, while any other string is not. */
export type TrackSubtypeName = `${TrackData["subtype"]}`;

export interface TrackKindMeta {
	hasSecondaryPath: boolean;
	supportsPlatforms: boolean;
	supportsLevelCrossing: boolean;
	canAddNamedLocationSubtypes: readonly string[];
}

export const KIND_META: Record<TrackKind, TrackKindMeta> = {
	straight: {
		hasSecondaryPath: false,
		supportsPlatforms: true,
		supportsLevelCrossing: true,
		canAddNamedLocationSubtypes: ["STRAIGHTH", "STRAIGHTV"],
	},
	directed: {
		hasSecondaryPath: false,
		supportsPlatforms: true,
		supportsLevelCrossing: false,
		canAddNamedLocationSubtypes: [
			"DIRECTEDLEFT",
			"DIRECTEDRIGHT",
			"DIRECTEDUP",
			"DIRECTEDDOWN",
		],
	},
	curved: {
		hasSecondaryPath: false,
		supportsPlatforms: false,
		supportsLevelCrossing: false,
		canAddNamedLocationSubtypes: [
			"CURVE1",
			"CURVE2",
			"CURVE3",
			"CURVE4",
			"CURVE5",
			"CURVE6",
			"CURVE7",
			"CURVE8",
		],
	},
	linked: {
		hasSecondaryPath: false,
		supportsPlatforms: false,
		supportsLevelCrossing: false,
		canAddNamedLocationSubtypes: [],
	},
	exit: {
		hasSecondaryPath: false,
		supportsPlatforms: false,
		supportsLevelCrossing: false,
		canAddNamedLocationSubtypes: [
			"EXITLEFT",
			"EXITRIGHT",
			"EXITUP",
			"EXITDOWN",
		],
	},
	buffer: {
		hasSecondaryPath: false,
		supportsPlatforms: true,
		supportsLevelCrossing: false,
		canAddNamedLocationSubtypes: [
			"BUFFERLEFT",
			"BUFFERRIGHT",
			"BUFFERUP",
			"BUFFERDOWN",
		],
	},
	signal: {
		hasSecondaryPath: false,
		supportsPlatforms: true,
		supportsLevelCrossing: false,
		// why: RailOS names timing points at signals, so the straight ones take a location.
		canAddNamedLocationSubtypes: [
			"SIGNALLEFT",
			"SIGNALRIGHT",
			"SIGNALUP",
			"SIGNALDOWN",
		],
	},
	bridgeUnderpass: {
		hasSecondaryPath: false,
		supportsPlatforms: true,
		supportsLevelCrossing: false,
		canAddNamedLocationSubtypes: [],
	},
	switch: {
		hasSecondaryPath: true,
		supportsPlatforms: true,
		supportsLevelCrossing: false,
		canAddNamedLocationSubtypes: [],
	},
	crossover: {
		hasSecondaryPath: true,
		supportsPlatforms: false,
		supportsLevelCrossing: false,
		canAddNamedLocationSubtypes: [],
	},
	flyover: {
		hasSecondaryPath: true,
		supportsPlatforms: false,
		supportsLevelCrossing: false,
		canAddNamedLocationSubtypes: [],
	},
};

// why: link indices are the 3×3 neighbourhood, row-major from the top-left, and the centre is never a link.

type SubtypeKey = string;

const STRAIGHT_LINKS: Record<SubtypeKey, [number, number]> = {
	STRAIGHTH: [3, 5],
	STRAIGHTV: [1, 7],
	STRAIGHTLEFTUP: [0, 8],
	STRAIGHTRIGHTUP: [2, 6],
};

const DIRECTED_LINKS: Record<SubtypeKey, number[]> = {
	DIRECTEDLEFT: [3, 5],
	DIRECTEDRIGHT: [3, 5],
	DIRECTEDUP: [1, 7],
	DIRECTEDDOWN: [1, 7],
	DIRECTEDLEFTUP: [0, 8],
	DIRECTEDRIGHTDOWN: [0, 8],
	DIRECTEDRIGHTUP: [2, 6],
	DIRECTEDLEFTDOWN: [2, 6],
};

const CURVES_90_DEG: Record<SubtypeKey, [number, number]> = {
	TIGHTCURVE1: [5, 7],
	TIGHTCURVE2: [3, 7],
	TIGHTCURVE3: [1, 5],
	TIGHTCURVE4: [1, 3],
};

const CURVES_135_DEG: Record<SubtypeKey, [number, number]> = {
	CURVE1: [5, 6],
	CURVE2: [3, 8],
	CURVE3: [0, 5],
	CURVE4: [2, 3],
	CURVE5: [1, 8],
	CURVE6: [1, 6],
	CURVE7: [2, 7],
	CURVE8: [0, 7],
};

const CURVED_LINKS: Record<SubtypeKey, [number, number]> = {
	...CURVES_90_DEG,
	...CURVES_135_DEG,
};

const LINKED_LINKS: Record<SubtypeKey, number[]> = {
	LINKLEFT: [5],
	LINKRIGHT: [3],
	LINKUP: [7],
	LINKDOWN: [1],
	LINKLEFTUP: [8],
	LINKRIGHTDOWN: [0],
	LINKLEFTDOWN: [2],
	LINKRIGHTUP: [6],
};

const EXIT_LINKS: Record<SubtypeKey, number[]> = {
	EXITLEFT: [5],
	EXITRIGHT: [3],
	EXITUP: [7],
	EXITDOWN: [1],
	EXITLEFTUP: [8],
	EXITRIGHTUP: [6],
	EXITLEFTDOWN: [2],
	EXITRIGHTDOWN: [0],
};

const BUFFER_LINKS: Record<SubtypeKey, number[]> = {
	BUFFERLEFT: [5],
	BUFFERRIGHT: [3],
	BUFFERUP: [7],
	BUFFERDOWN: [1],
	BUFFERLEFTUP: [8],
	BUFFERRIGHTUP: [6],
	BUFFERLEFTDOWN: [2],
	BUFFERRIGHTDOWN: [0],
};

const SIGNAL_LINKS: Record<SubtypeKey, number[]> = {
	SIGNALLEFT: [3, 5],
	SIGNALRIGHT: [3, 5],
	SIGNALUP: [1, 7],
	SIGNALDOWN: [1, 7],
	SIGNALLEFTUP: [0, 8],
	SIGNALRIGHTDOWN: [0, 8],
	SIGNALRIGHTUP: [2, 6],
	SIGNALLEFTDOWN: [2, 6],
};

const BRIDGE_UNDERPASS_LINKS: Record<SubtypeKey, number[]> = {
	BRIDGE1: [3, 5],
	UNDERPASS1: [3, 5],
	BRIDGE2: [1, 7],
	UNDERPASS2: [1, 7],
};

const SWITCH_LINKS: Record<SubtypeKey, number[]> = {
	SWITCHTIGHT1: [1, 3, 5],
	SWITCHTIGHT2: [1, 3, 5],
	SWITCHTIGHT3: [3, 5, 7],
	SWITCHTIGHT4: [3, 5, 7],
	SWITCHTIGHT5: [1, 3, 7],
	SWITCHTIGHT6: [1, 5, 7],
	SWITCHTIGHT7: [1, 3, 7],
	SWITCHTIGHT8: [1, 5, 7],
	SWITCHSPLIT1: [2, 3, 8],
	SWITCHSPLIT2: [0, 5, 6],
	SWITCHSPLIT3: [2, 3, 7],
	SWITCHSPLIT4: [1, 5, 6],
	SWITCHSPLIT5: [1, 3, 8],
	SWITCHSPLIT6: [0, 5, 7],
	SWITCHSPLIT7: [0, 2, 7],
	SWITCHSPLIT8: [1, 6, 8],
	SWITCH1: [2, 3, 5],
	SWITCH2: [0, 3, 5],
	SWITCH3: [3, 5, 8],
	SWITCH4: [3, 5, 6],
	SWITCH5: [0, 1, 7],
	SWITCH6: [1, 2, 7],
	SWITCH7: [1, 6, 7],
	SWITCH8: [1, 7, 8],
	SWITCH9: [0, 1, 8],
	SWITCH10: [1, 2, 6],
	SWITCH11: [2, 6, 7],
	SWITCH12: [0, 7, 8],
	SWITCH13: [0, 3, 8],
	SWITCH14: [2, 5, 6],
	SWITCH15: [2, 3, 6],
	SWITCH16: [0, 5, 8],
};

const CROSSOVER_LINKS: Record<SubtypeKey, number[]> = {
	CROSSOVER1: [1, 3, 5, 7],
	CROSSOVER2: [0, 2, 6, 8],
	CROSSOVER3: [0, 1, 7, 8],
	CROSSOVER4: [1, 2, 6, 7],
	CROSSOVER5: [0, 3, 5, 8],
	CROSSOVER6: [2, 3, 5, 6],
};

const FLYOVER_LINKS: Record<SubtypeKey, number[]> = {
	FLYOVER1: [1, 3, 5, 7],
	FLYOVER2: [1, 3, 5, 7],
	FLYOVER3: [0, 2, 6, 8],
	FLYOVER4: [0, 2, 6, 8],
	FLYOVER5: [0, 1, 7, 8],
	FLYOVER6: [1, 2, 6, 7],
	FLYOVER7: [0, 1, 7, 8],
	FLYOVER8: [1, 2, 6, 7],
	FLYOVER9: [0, 3, 5, 8],
	FLYOVER10: [2, 3, 5, 6],
	FLYOVER11: [0, 3, 5, 8],
	FLYOVER12: [2, 3, 5, 6],
};

const LINK_TABLES: Record<TrackKind, Record<SubtypeKey, number[]>> = {
	straight: STRAIGHT_LINKS,
	directed: DIRECTED_LINKS,
	curved: CURVED_LINKS,
	linked: LINKED_LINKS,
	exit: EXIT_LINKS,
	buffer: BUFFER_LINKS,
	signal: SIGNAL_LINKS,
	bridgeUnderpass: BRIDGE_UNDERPASS_LINKS,
	switch: SWITCH_LINKS,
	crossover: CROSSOVER_LINKS,
	flyover: FLYOVER_LINKS,
};

export function getLinksForSubtype(
	kind: TrackKind,
	subtype: TrackSubtypeName,
): number[] {
	return LINK_TABLES[kind]?.[subtype] ?? [];
}

export function isValidSubtype(kind: TrackKind, subtype: SubtypeKey): boolean {
	return Object.hasOwn(LINK_TABLES[kind] ?? {}, subtype);
}

export function hasSecondaryPath(kind: TrackKind): boolean {
	return KIND_META[kind].hasSecondaryPath;
}

export function supportsPlatforms(kind: TrackKind): boolean {
	return KIND_META[kind].supportsPlatforms;
}

export function supportsLevelCrossing(kind: TrackKind): boolean {
	return KIND_META[kind].supportsLevelCrossing;
}

/** why: the arrow direction is not in the link mask — DIRECTEDLEFT and DIRECTEDRIGHT both occupy links [3, 5]. */
const DIRECTED_FLOW: Record<SubtypeKey, { entry: number; exit: number }> = {
	DIRECTEDLEFT: { entry: 5, exit: 3 },
	DIRECTEDRIGHT: { entry: 3, exit: 5 },
	DIRECTEDUP: { entry: 7, exit: 1 },
	DIRECTEDDOWN: { entry: 1, exit: 7 },
	DIRECTEDLEFTUP: { entry: 8, exit: 0 },
	DIRECTEDRIGHTDOWN: { entry: 0, exit: 8 },
	DIRECTEDRIGHTUP: { entry: 6, exit: 2 },
	DIRECTEDLEFTDOWN: { entry: 2, exit: 6 },
};

export function getDirectedFlow(
	subtype: TrackSubtypeName,
): { entry: number; exit: number } | null {
	return DIRECTED_FLOW[subtype] ?? null;
}

/** why: nine slots, links 0–8, so a→b and b→a never share a key. */
const LINK_GRID_SPAN = 9;

/** why: index 4 is the cell itself in the 3×3 neighbourhood, so it is never a connection. */
export const LINK_CENTRE = (LINK_GRID_SPAN - 1) / 2;

export const oppositeLink = (link: number): number => LINK_GRID_SPAN - 1 - link;

const directedPair = (entry: number, exit: number): number =>
	entry * LINK_GRID_SPAN + exit;

const bothWays = (pairs: readonly (readonly [number, number])[]): number[] =>
	pairs.flatMap(([a, b]) => [directedPair(a, b), directedPair(b, a)]);

/** why: a switch may only route along a straight or curve; tight and split switches share a mask, so they are not looked up here. */
const GEOMETRIC_PAIRS: ReadonlySet<number> = new Set(
	[...Object.values(STRAIGHT_LINKS), ...Object.values(CURVED_LINKS)].flatMap(
		(pair) => bothWays([pair]),
	),
);

/** why: tight and split switches that share a link mask differ in which way the curve goes, and the branch-to-branch pairing is not a rail. */
const SWITCH_PAIRS: Readonly<Partial<Record<SubtypeKey, ReadonlySet<number>>>> =
	{
		SWITCHTIGHT1: new Set(
			bothWays([
				[3, 5],
				[1, 3],
			]),
		),
		SWITCHTIGHT2: new Set(
			bothWays([
				[3, 5],
				[1, 5],
			]),
		),
		SWITCHTIGHT3: new Set(
			bothWays([
				[3, 5],
				[3, 7],
			]),
		),
		SWITCHTIGHT4: new Set(
			bothWays([
				[3, 5],
				[5, 7],
			]),
		),
		SWITCHTIGHT5: new Set(
			bothWays([
				[1, 7],
				[3, 7],
			]),
		),
		SWITCHTIGHT6: new Set(
			bothWays([
				[1, 7],
				[5, 7],
			]),
		),
		SWITCHTIGHT7: new Set(
			bothWays([
				[1, 7],
				[1, 3],
			]),
		),
		SWITCHTIGHT8: new Set(
			bothWays([
				[1, 7],
				[1, 5],
			]),
		),
		SWITCHSPLIT1: new Set(
			bothWays([
				[2, 3],
				[3, 8],
			]),
		),
		SWITCHSPLIT2: new Set(
			bothWays([
				[0, 5],
				[5, 6],
			]),
		),
		SWITCHSPLIT3: new Set(
			bothWays([
				[2, 3],
				[2, 7],
			]),
		),
		SWITCHSPLIT4: new Set(
			bothWays([
				[1, 6],
				[5, 6],
			]),
		),
		SWITCHSPLIT5: new Set(
			bothWays([
				[1, 8],
				[3, 8],
			]),
		),
		SWITCHSPLIT6: new Set(
			bothWays([
				[0, 5],
				[0, 7],
			]),
		),
		SWITCHSPLIT7: new Set(
			bothWays([
				[0, 7],
				[2, 7],
			]),
		),
		SWITCHSPLIT8: new Set(
			bothWays([
				[1, 6],
				[1, 8],
			]),
		),
	};

/** why: section selection ignores one-way arrows, and preferred directions do not, because a one-way arrow still occupies both links. */
export function isTraversableLinkPair(
	kind: TrackKind,
	subtype: TrackSubtypeName,
	entry: number,
	exit: number,
	respectOneWay = false,
): boolean {
	if (entry === exit) return false;
	if (kind === "crossover" || kind === "flyover")
		return exit === oppositeLink(entry);
	if (kind === "switch") {
		const explicit = SWITCH_PAIRS[subtype];
		if (explicit) return explicit.has(directedPair(entry, exit));
		return GEOMETRIC_PAIRS.has(directedPair(entry, exit));
	}
	if (kind === "directed" && respectOneWay) {
		const flow = DIRECTED_FLOW[subtype];
		return flow === undefined || (entry === flow.entry && exit === flow.exit);
	}
	return true;
}

export interface Rail {
	a: number;
	b: number;
	/** why: the diverging leg of a switch, or the second path of a crossover — the one secondary speed and length describe. */
	secondary: boolean;
}

export function getRails(kind: TrackKind, subtype: TrackSubtypeName): Rail[] {
	const links = getLinksForSubtype(kind, subtype);
	const rails: { a: number; b: number }[] = [];
	for (const [i, a] of links.entries()) {
		for (const b of links.slice(i + 1)) {
			if (isTraversableLinkPair(kind, subtype, a, b)) rails.push({ a, b });
		}
	}
	if (!hasSecondaryPath(kind) || rails.length < 2) {
		return rails.map((r) => ({ ...r, secondary: false }));
	}
	const mainIndex =
		kind === "switch"
			? switchMainRailIndex(rails)
			: rails.indexOf(
					rails.reduce((best, r) =>
						Math.min(r.a, r.b) < Math.min(best.a, best.b) ? r : best,
					),
				);
	return rails.map((r, i) => ({ ...r, secondary: i !== mainIndex }));
}

function switchMainRailIndex(
	rails: readonly { a: number; b: number }[],
): number {
	const straight = rails.findIndex((r) => r.b === oppositeLink(r.a));
	if (straight !== -1) return straight;
	const [first, second] = rails;
	if (!first || !second) return 0;
	const stem = first.a === second.a || first.a === second.b ? first.a : first.b;
	const far = (r: { a: number; b: number }) => (r.a === stem ? r.b : r.a);
	return far(first) <= far(second) ? 0 : 1;
}

/** why: the art draws this rail unbroken over the other. Trains run on both levels alike, so nothing but the drawing depends on it. */
const FLYOVER_TOP_LINKS: Record<SubtypeKey, readonly [number, number]> = {
	FLYOVER1: [1, 7],
	FLYOVER2: [3, 5],
	FLYOVER3: [0, 8],
	FLYOVER4: [2, 6],
	FLYOVER5: [1, 7],
	FLYOVER6: [1, 7],
	FLYOVER7: [0, 8],
	FLYOVER8: [2, 6],
	FLYOVER9: [3, 5],
	FLYOVER10: [3, 5],
	FLYOVER11: [0, 8],
	FLYOVER12: [2, 6],
};

export function flyoverTopLinks(
	subtype: TrackSubtypeName,
): readonly [number, number] | null {
	return FLYOVER_TOP_LINKS[subtype] ?? null;
}

/** why: RailOS draws the signal on the driver's left, so SIGNALLEFT faces trains leaving through link 3. */
const SIGNAL_EXIT_LINK: Record<SubtypeKey, number> = {
	SIGNALLEFT: 3,
	SIGNALRIGHT: 5,
	SIGNALUP: 1,
	SIGNALDOWN: 7,
	SIGNALLEFTUP: 0,
	SIGNALRIGHTDOWN: 8,
	SIGNALRIGHTUP: 2,
	SIGNALLEFTDOWN: 6,
};

export function signalFacingExit(subtype: TrackSubtypeName): number | null {
	return SIGNAL_EXIT_LINK[subtype] ?? null;
}

const STRAIGHT_CODES: Record<SubtypeKey, string> = {
	STRAIGHTH: "SH",
	STRAIGHTV: "SV",
	STRAIGHTLEFTUP: "SLU",
	STRAIGHTRIGHTUP: "SRU",
};

const DIRECTED_CODES: Record<SubtypeKey, string> = {
	DIRECTEDLEFT: "DL",
	DIRECTEDRIGHT: "DR",
	DIRECTEDUP: "DU",
	DIRECTEDDOWN: "DD",
	DIRECTEDLEFTUP: "DLU",
	DIRECTEDRIGHTUP: "DRU",
	DIRECTEDLEFTDOWN: "DLD",
	DIRECTEDRIGHTDOWN: "DRD",
};

const CURVED_CODES: Record<SubtypeKey, string> = {
	TIGHTCURVE1: "TC1",
	TIGHTCURVE2: "TC2",
	TIGHTCURVE3: "TC3",
	TIGHTCURVE4: "TC4",
	CURVE1: "C1",
	CURVE2: "C2",
	CURVE3: "C3",
	CURVE4: "C4",
	CURVE5: "C5",
	CURVE6: "C6",
	CURVE7: "C7",
	CURVE8: "C8",
};

const LINKED_CODES: Record<SubtypeKey, string> = {
	LINKLEFT: "LL",
	LINKRIGHT: "LR",
	LINKUP: "LU",
	LINKDOWN: "LD",
	LINKLEFTUP: "LLU",
	LINKRIGHTUP: "LRU",
	LINKLEFTDOWN: "LLD",
	LINKRIGHTDOWN: "LRD",
};

const EXIT_CODES: Record<SubtypeKey, string> = {
	EXITLEFT: "EL",
	EXITRIGHT: "ER",
	EXITUP: "EU",
	EXITDOWN: "ED",
	EXITLEFTUP: "ELU",
	EXITRIGHTUP: "ERU",
	EXITLEFTDOWN: "ELD",
	EXITRIGHTDOWN: "ERD",
};

const BUFFER_CODES: Record<SubtypeKey, string> = {
	BUFFERLEFT: "BL",
	BUFFERRIGHT: "BR",
	BUFFERUP: "BU",
	BUFFERDOWN: "BD",
	BUFFERLEFTUP: "BLU",
	BUFFERRIGHTUP: "BRU",
	BUFFERLEFTDOWN: "BLD",
	BUFFERRIGHTDOWN: "BRD",
};

const SIGNAL_CODES: Record<SubtypeKey, string> = {
	SIGNALLEFT: "SIGL",
	SIGNALRIGHT: "SIGR",
	SIGNALUP: "SIGU",
	SIGNALDOWN: "SIGD",
	SIGNALLEFTUP: "SIGLU",
	SIGNALRIGHTUP: "SIGRU",
	SIGNALLEFTDOWN: "SIGLD",
	SIGNALRIGHTDOWN: "SIGRD",
};

const BRIDGE_UNDERPASS_CODES: Record<SubtypeKey, string> = {
	BRIDGE1: "BR1",
	BRIDGE2: "BR2",
	UNDERPASS1: "UP1",
	UNDERPASS2: "UP2",
};

const SWITCH_CODES: Record<SubtypeKey, string> = {
	SWITCHTIGHT1: "SWT1",
	SWITCHTIGHT2: "SWT2",
	SWITCHTIGHT3: "SWT3",
	SWITCHTIGHT4: "SWT4",
	SWITCHTIGHT5: "SWT5",
	SWITCHTIGHT6: "SWT6",
	SWITCHTIGHT7: "SWT7",
	SWITCHTIGHT8: "SWT8",
	SWITCHSPLIT1: "SWS1",
	SWITCHSPLIT2: "SWS2",
	SWITCHSPLIT3: "SWS3",
	SWITCHSPLIT4: "SWS4",
	SWITCHSPLIT5: "SWS5",
	SWITCHSPLIT6: "SWS6",
	SWITCHSPLIT7: "SWS7",
	SWITCHSPLIT8: "SWS8",
	SWITCH1: "SW1",
	SWITCH2: "SW2",
	SWITCH3: "SW3",
	SWITCH4: "SW4",
	SWITCH5: "SW5",
	SWITCH6: "SW6",
	SWITCH7: "SW7",
	SWITCH8: "SW8",
	SWITCH9: "SW9",
	SWITCH10: "SW10",
	SWITCH11: "SW11",
	SWITCH12: "SW12",
	SWITCH13: "SW13",
	SWITCH14: "SW14",
	SWITCH15: "SW15",
	SWITCH16: "SW16",
};

const CROSSOVER_CODES: Record<SubtypeKey, string> = {
	CROSSOVER1: "CR1",
	CROSSOVER2: "CR2",
	CROSSOVER3: "CR3",
	CROSSOVER4: "CR4",
	CROSSOVER5: "CR5",
	CROSSOVER6: "CR6",
};

const FLYOVER_CODES: Record<SubtypeKey, string> = {
	FLYOVER1: "F1",
	FLYOVER2: "F2",
	FLYOVER3: "F3",
	FLYOVER4: "F4",
	FLYOVER5: "F5",
	FLYOVER6: "F6",
	FLYOVER7: "F7",
	FLYOVER8: "F8",
	FLYOVER9: "F9",
	FLYOVER10: "F10",
	FLYOVER11: "F11",
	FLYOVER12: "F12",
};

const CODE_TABLES: Record<TrackKind, Record<SubtypeKey, string>> = {
	straight: STRAIGHT_CODES,
	directed: DIRECTED_CODES,
	curved: CURVED_CODES,
	linked: LINKED_CODES,
	exit: EXIT_CODES,
	buffer: BUFFER_CODES,
	signal: SIGNAL_CODES,
	bridgeUnderpass: BRIDGE_UNDERPASS_CODES,
	switch: SWITCH_CODES,
	crossover: CROSSOVER_CODES,
	flyover: FLYOVER_CODES,
};

export function subtypeToCode(
	kind: TrackKind,
	subtype: TrackSubtypeName,
): string {
	return CODE_TABLES[kind][subtype] ?? subtype;
}

const KIND_LABELS: Record<TrackKind, string> = {
	straight: "StraightTrack",
	directed: "DirectedTrack",
	curved: "CurvedTrack",
	linked: "LinkedTrack",
	exit: "ExitTrack",
	buffer: "BufferTrack",
	signal: "SignalTrack",
	bridgeUnderpass: "BridgeUnderpassTrack",
	switch: "SwitchTrack",
	crossover: "CrossoverTrack",
	flyover: "FlyoverTrack",
};

export function kindToLabel(kind: TrackKind): string {
	return KIND_LABELS[kind];
}
