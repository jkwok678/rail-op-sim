/** why: follows RailOS TTrack::LoadTrack, TTextHandler::LoadText and TOnePrefDir::LoadPrefDir, and builds through the real model so the result matches an editor-built map. */

import { NamedElement, Text } from "../element";
import { ParapetType, Platform } from "../enums";
import type { HomeView } from "../map/home-view";
import { Map_ } from "../map/map";
import { cellToLocation } from "../timetable/locations";
import type { Cell } from "../timetable/types";
import { SignalAspect } from "../track/signal-aspects";
import type { Track } from "../track/track";
import {
	getDirectedFlow,
	getRails,
	type Rail,
	signalFacingExit,
	type TrackData,
	type TrackKind,
} from "../track/track-data";
import { createTrackData } from "../track/track-factory";
import {
	flyoverSubtype,
	linkOf,
	linksOf,
	linksOfTag,
	type Piece,
	pairKey,
	pieceOf,
	SIGNAL_END,
	SUBTYPES,
	subtypeByLinks,
	switchSubtype,
} from "./pieces";

interface ActiveElement {
	tv: number;
	tag: number;
	h: number;
	v: number;
	partner: number | null;
	lengths: [number, number];
	speeds: [number, number];
	locationName: string;
	activeName: string;
	marker: string;
}

interface InactiveElement {
	tag: number;
	h: number;
	v: number;
	name: string;
}

interface RlyText {
	x: number;
	y: number;
	text: string;
	font: string;
	size: number;
	colour: number;
	style: number;
}

/** why: compass codes stay raw until build, so a code with no direction is a warning there instead of a parse failure. */
interface RlyPrefDir {
	tv: number;
	entryCompass: number;
	exitCompass: number;
}

interface Rly {
	active: ActiveElement[];
	inactive: InactiveElement[];
	texts: RlyText[];
	prefDirs: RlyPrefDir[];
	home: [number, number];
	graphics: number;
}

export interface RailosRailwayResult {
	/** why: one element coordinate per cell, the editor's scale, not RailOS pixels. */
	map: Map_;
	warnings: string[];
	counts: { trackElements: number; otherElements: number; labels: number };
}

export class InvalidRailosFileError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "InvalidRailosFileError";
	}
}

class Lines {
	private i = 0;
	constructor(private readonly lines: string[]) {}
	str(): string {
		return (this.lines[this.i++] ?? "").replace(/\r|\0/g, "").trimEnd();
	}
	/** why: RailOS writes plain integers; parseInt would read "1e3" as 1 and silently change the value. */
	int(): number {
		const s = this.str().trim();
		const n = /^-?\d+$/.test(s) ? Number(s) : Number.NaN;
		if (!Number.isSafeInteger(n)) {
			throw new InvalidRailosFileError(
				`Not a RailOS railway: line ${this.i} should be a number, not "${s}".`,
			);
		}
		return n;
	}
	bool(): boolean {
		return this.int() !== 0;
	}
	skipInts(fields: readonly string[]): void {
		for (let i = 0; i < fields.length; i++) this.int();
	}
	skipStrs(fields: readonly string[]): void {
		for (let i = 0; i < fields.length; i++) this.str();
	}
	skipBools(fields: readonly string[]): void {
		for (let i = 0; i < fields.length; i++) this.bool();
	}
}

function readActive(lines: Lines): ActiveElement {
	const tv = lines.int();
	const tag = lines.int();
	const h = lines.int();
	const v = lines.int();
	let partner: number | null = null;
	const piece = pieceOf(tag);
	if (piece === "gap") {
		lines.skipInts(["ConnLinkPos"]);
		partner = lines.int();
	}
	if (piece === "signal" || piece === "points") lines.skipInts(["attribute"]);
	if (piece === "signal") lines.skipInts(["calling-on"]);
	const lengths: [number, number] = [lines.int(), lines.int()];
	const speeds: [number, number] = [lines.int(), lines.int()];
	const locationName = lines.str();
	const activeName = lines.str();
	const marker = lines.str();
	return {
		tv,
		tag,
		h,
		v,
		partner,
		lengths,
		speeds,
		locationName,
		activeName,
		marker,
	};
}

function readRly(text: string): Rly {
	const lines = new Lines(text.split("\n"));
	lines.skipStrs(["version"]);
	const home: [number, number] = [lines.int(), lines.int()];
	const active: ActiveElement[] = [];
	const nActive = lines.int();
	// why: RailOS adds a 1 to this marker when a list of pictures follows everything else.
	const hasGraphics = lines.str() === "**Active elements**1";
	for (let k = 0; k < nActive; k++) active.push(readActive(lines));
	const inactive: InactiveElement[] = [];
	const nInactive = lines.int();
	lines.skipStrs(["**Inactive elements**"]);
	for (let k = 0; k < nInactive; k++) {
		lines.int();
		const tag = lines.int();
		const h = lines.int();
		const v = lines.int();
		const name = lines.str();
		lines.skipStrs(["marker"]);
		inactive.push({ tag, h, v, name });
	}
	const texts: RlyText[] = [];
	const nTexts = lines.int();
	for (let k = 0; k < nTexts; k++) {
		const x = lines.int();
		const y = lines.int();
		const text = lines.str();
		const font = lines.str();
		const size = lines.int();
		const colour = lines.int();
		lines.skipInts(["charset"]);
		const style = lines.int();
		texts.push({ x, y, text, font, size, colour, style });
	}
	const prefDirs: RlyPrefDir[] = [];
	const nPref = lines.int();
	for (let k = 0; k < nPref; k++) {
		lines.skipInts(["position in PrefDirVector"]);
		const tv = lines.int();
		const eLink = lines.int();
		lines.skipInts(["ELinkPos"]);
		const xLink = lines.int();
		lines.skipInts(["XLinkPos", "EXNumber", "CheckCount"]);
		lines.skipBools(["IsARoute", "AutoSignals", "PrefDirRoute"]);
		lines.skipStrs(["marker"]);
		prefDirs.push({ tv, entryCompass: eLink, exitCompass: xLink });
	}
	const graphics = hasGraphics ? lines.int() : 0;
	return { active, inactive, texts, prefDirs, home, graphics };
}

/** why: RailOS (H, V) counts screen y downward; our cell counts +Y up. */
export const railosCell = (h: number, v: number): Cell => ({ gx: h, gy: -v });
const where = (h: number, v: number): string => `RailOS (${h}, ${v})`;
const cellKey = (h: number, v: number): string => `${h},${v}`;

/** why: a compass code outside 1–9 (or the unused 5) has no direction, so the caller can warn instead of throwing. */
function compassLink(compass: number): number | null {
	return Number.isInteger(compass) &&
		compass >= 1 &&
		compass <= 9 &&
		compass !== 5
		? linkOf(compass)
		: null;
}

/** why: one imported track and the RailOS element it came from, so a later warning can name the element's cell. */
interface Placed {
	track: Track;
	el: ActiveElement;
}

/** why: the editor uses one element coordinate per cell. */
const APP_IMAGE_SIZE = 1;
/** why: RailOS free-standing labels are in pixels, 16 per cell. */
const RAILOS_CELL_PIXELS = 16;

const PLATFORM_SIDE: Readonly<Record<number, Platform>> = {
	76: Platform.UP,
	77: Platform.DOWN,
	78: Platform.LEFT,
	79: Platform.RIGHT,
};

const FIRST_PARAPET_TAG = 97;

/** why: RailOS parapet tags do not map to PARAPET(tag − 96); the two sets order their blocks of five differently. */
// biome-ignore format: one row per RailOS block of tags
const PARAPET_TYPE: readonly ParapetType[] = [
	ParapetType.PARAPET1,
	ParapetType.PARAPET2,
	ParapetType.PARAPET3,
	ParapetType.PARAPET4,
	ParapetType.PARAPET5,
	ParapetType.PARAPET11,
	ParapetType.PARAPET12,
	ParapetType.PARAPET13,
	ParapetType.PARAPET14,
	ParapetType.PARAPET15,
	ParapetType.PARAPET21,
	ParapetType.PARAPET22,
	ParapetType.PARAPET23,
	ParapetType.PARAPET24,
	ParapetType.PARAPET6,
	ParapetType.PARAPET7,
	ParapetType.PARAPET8,
	ParapetType.PARAPET9,
	ParapetType.PARAPET10,
	ParapetType.PARAPET16,
	ParapetType.PARAPET17,
	ParapetType.PARAPET18,
	ParapetType.PARAPET19,
	ParapetType.PARAPET20,
	ParapetType.PARAPET25,
	ParapetType.PARAPET26,
	ParapetType.PARAPET27,
	ParapetType.PARAPET28,
];

/** why: one conversion run, so warnings cannot leak from one file into the next. */
class RailwayBuilder {
	readonly warnings: string[] = [];
	readonly map = new Map_();
	private readonly activeTvs: Set<number>;

	constructor(private readonly rly: Rly) {
		this.map.setImageSize(APP_IMAGE_SIZE);
		this.activeTvs = new Set(rly.active.map((el) => el.tv));
	}

	build(): Map_ {
		const byTv = new Map<number, Placed>();
		this.map.deferPreferredDirectionRevalidation(() => {
			const byCell = new Map<string, ActiveElement>();
			for (const el of this.rly.active) {
				const placed = this.placeActive(el, byCell);
				if (placed) byTv.set(el.tv, placed);
			}
			this.pairGaps(byTv);
			for (const p of this.rly.prefDirs) this.applyPrefDir(p, byTv);
		});
		this.placeInactive();
		this.nameEverything();
		this.map.makeTrackList();
		return this.map;
	}

	/** why: RailOS keeps one active element per cell and silently ignores an exact repeat, so a repeat is a no-op and any other clash is reported. */
	private placeActive(
		el: ActiveElement,
		byCell: Map<string, ActiveElement>,
	): Placed | null {
		const first = byCell.get(cellKey(el.h, el.v));
		const { x, y } = cellToLocation(this.map, railosCell(el.h, el.v));
		if (first) {
			const track = this.map.getTrackAt(x, y);
			if (first.tag === el.tag && track) return { track, el: first };
			this.warnings.push(
				`${where(el.h, el.v)}: RailOS piece ${el.tag} is on the same cell as piece ${first.tag}; skipped.`,
			);
			return null;
		}
		const data = this.trackDataFor(el);
		if (!data) {
			this.warnings.push(
				`${where(el.h, el.v)}: no equivalent for RailOS piece ${el.tag}; skipped.`,
			);
			return null;
		}
		const track = this.map.addTrack(data, x, y);
		applyFigures(track, el);
		byCell.set(cellKey(el.h, el.v), el);
		return { track, el };
	}

	private applyPrefDir(p: RlyPrefDir, byTv: Map<number, Placed>): void {
		const placed = byTv.get(p.tv);
		if (!placed) {
			// why: a preferred direction on a track that was skipped is already covered by that track's warning.
			if (!this.activeTvs.has(p.tv)) {
				this.warnings.push(
					`preferred direction names RailOS track ${p.tv}, which is not in the file; dropped.`,
				);
			}
			return;
		}
		const { track, el } = placed;
		const entry = compassLink(p.entryCompass);
		const exit = compassLink(p.exitCompass);
		if (entry === null || exit === null) {
			this.warnings.push(
				`${where(el.h, el.v)}: preferred direction uses unknown compass codes ${p.entryCompass}→${p.exitCompass}; dropped.`,
			);
			return;
		}
		if (!track.addPreferredDirection(entry, exit)) {
			this.warnings.push(
				`${where(el.h, el.v)}: preferred direction ${entry}→${exit} not valid here; dropped.`,
			);
		}
	}

	/** why: a gap's partner is the element its Conn[0] names, and both mouths must be connected. The map pairs by two clicks, so only two distinct, unpaired gaps are ever handed to it. */
	private pairGaps(byTv: Map<number, Placed>): void {
		const paired = new Set<Track>();
		for (const { track, el } of byTv.values()) {
			if (el.partner === null || paired.has(track)) continue;
			const other = byTv.get(el.partner)?.track;
			if (
				!other ||
				other === track ||
				paired.has(other) ||
				track.data.kind !== "linked" ||
				other.data.kind !== "linked"
			) {
				this.warnings.push(
					`${where(el.h, el.v)}: gap names RailOS track ${el.partner} as its partner, which is not a free gap; left unconnected.`,
				);
				continue;
			}
			this.map.connectTwoLinkedTracks(
				track.getLocationX(),
				track.getLocationY(),
			);
			this.map.connectTwoLinkedTracks(
				other.getLocationX(),
				other.getLocationY(),
			);
			paired.add(track).add(other);
		}
	}

	private trackDataFor(el: ActiveElement): TrackData | null {
		const piece = pieceOf(el.tag);
		const builder = TRACK_BUILDERS[piece];
		if (piece !== "arrow" && !builder) return null;
		const links = linksOf(el.tag);
		if (piece === "arrow") return this.arrowData(el, links);
		return builder?.(el, links) ?? null;
	}

	/** why: a one-way arrow with a single preferred direction becomes directed track; any other count falls back to straight. */
	private arrowData(el: ActiveElement, links: number[]): TrackData | null {
		const pairs = this.rly.prefDirs.filter((p) => p.tv === el.tv);
		const one = pairs.length === 1 ? pairs[0] : null;
		const entry = one ? compassLink(one.entryCompass) : null;
		const exit = one ? compassLink(one.exitCompass) : null;
		const directed = SUBTYPES.directed.find((s) => {
			const flow = getDirectedFlow(s);
			return flow?.entry === entry && flow.exit === exit;
		});
		if (directed) return createTrackData("directed", directed);
		this.warnings.push(
			`${where(el.h, el.v)}: one-way arrow has ${pairs.length} preferred directions; imported as two-way straight track.`,
		);
		const straight = subtypeByLinks("straight", links);
		return straight ? createTrackData("straight", straight) : null;
	}

	private placePlatform(el: InactiveElement, x: number, y: number): void {
		const side = PLATFORM_SIDE[el.tag];
		const track = this.map.getTrackAt(x, y);
		const before = track?.platformsToString();
		if (side !== undefined) this.map.addPlatform(side, x, y);
		if (!track || track.platformsToString() === before) {
			this.warnings.push(
				`${where(el.h, el.v)}: platform could not be added to the track there; skipped.`,
			);
		}
	}

	private placeParapet(el: InactiveElement, x: number, y: number): void {
		const index = el.tag - FIRST_PARAPET_TAG;
		const parapet = index < 0 ? undefined : PARAPET_TYPE.at(index);
		if (parapet === undefined) {
			this.warnings.push(
				`${where(el.h, el.v)}: no equivalent for RailOS parapet ${el.tag}; skipped.`,
			);
			return;
		}
		this.map.createAddParapet(parapet, x, y);
	}

	private placeLevelCrossing(el: InactiveElement, x: number, y: number): void {
		this.map.addLevelCrossing(x, y);
		if (!this.map.getTrackAt(x, y)?.hasLevelCrossing()) {
			this.warnings.push(
				`${where(el.h, el.v)}: level crossing needs plain straight track with nothing else on it; skipped.`,
			);
		}
	}

	/** why: concourses and parapets fill a whole cell, so anything already there blocks them. */
	private placeAlone(
		el: InactiveElement,
		x: number,
		y: number,
		place: () => void,
	): void {
		if (this.map.checkElementExists(x, y)) {
			this.warnings.push(
				`${where(el.h, el.v)}: RailOS piece ${el.tag} needs an empty cell; skipped.`,
			);
			return;
		}
		place();
	}

	private placeOneInactive(el: InactiveElement, x: number, y: number): void {
		const piece = pieceOf(el.tag);
		if (piece === "platform") {
			this.placePlatform(el, x, y);
		} else if (piece === "concourse") {
			this.placeAlone(el, x, y, () => this.map.createAddConcourse(x, y));
		} else if (piece === "parapet") {
			this.placeAlone(el, x, y, () => this.placeParapet(el, x, y));
		} else if (piece === "named") {
			this.map.createAddNamedLocation(x, y);
			if (!this.map.getNamedLocationAt(x, y)) {
				this.warnings.push(
					`${where(el.h, el.v)}: named location could not be placed there; skipped.`,
				);
			}
		} else if (piece === "levelCrossing") {
			this.placeLevelCrossing(el, x, y);
		} else {
			this.warnings.push(
				`${where(el.h, el.v)}: no equivalent for RailOS inactive piece ${el.tag}; skipped.`,
			);
		}
	}

	/** why: RailOS ignores an exact repeat of an inactive piece on its cell, so the import does too, silently. */
	private placeInactive(): void {
		const seen = new Set<string>();
		for (const el of this.rly.inactive) {
			const key = `${cellKey(el.h, el.v)}:${el.tag}`;
			if (seen.has(key)) continue;
			seen.add(key);
			const { x, y } = cellToLocation(this.map, railosCell(el.h, el.v));
			this.placeOneInactive(el, x, y);
		}
	}

	/** why: one Text is shared by every element with that location name, and a free RailOS label with the same words keeps its position. */
	private nameEverything(): void {
		const map = this.map;
		const freeTexts = new Map<string, RlyText>();
		for (const t of this.rly.texts)
			if (!freeTexts.has(t.text)) freeTexts.set(t.text, t);
		const texts = new Map<string, Text>();
		const used = new Set<RlyText>();

		const textFor = (name: string, fallback: Cell): Text => {
			const existing = texts.get(name);
			if (existing) return existing;
			const free = freeTexts.get(name);
			if (free) used.add(free);
			const text = free
				? freeText(free)
				: new Text(fallback.gx, fallback.gy, name, {
						family: "sans-serif",
						pointSize: 10,
					});
			map.addText(text);
			texts.set(name, text);
			return text;
		};

		this.nameInactive(textFor);
		this.nameActive(textFor);

		// why: a label that matched no location name is free-standing and still has to be placed.
		for (const t of this.rly.texts) if (!used.has(t)) map.addText(freeText(t));
	}

	private nameInactive(textFor: (name: string, fallback: Cell) => Text): void {
		for (const el of this.rly.inactive) {
			const piece = pieceOf(el.tag);
			if (!el.name || (piece !== "named" && piece !== "concourse")) continue;
			const cell = railosCell(el.h, el.v);
			const target =
				piece === "named"
					? this.map.getNamedLocationAt(cell.gx, cell.gy)
					: this.map.getElementAt(cell.gx, cell.gy);
			if (target instanceof NamedElement) {
				target.setText(textFor(el.name, cell));
			}
		}
	}

	private nameActive(textFor: (name: string, fallback: Cell) => Text): void {
		for (const el of this.rly.active) {
			const cell = railosCell(el.h, el.v);
			const track = this.map.getTrackAt(cell.gx, cell.gy);
			if (!track) continue;
			const bridge = track.data.kind === "bridgeUnderpass";
			if (!track.hasPlatform() && !track.hasLinkedNamedLocation() && !bridge)
				continue;
			const name =
				el.activeName ||
				el.locationName ||
				(bridge ? `Footbridge (${cell.gx}, ${cell.gy})` : "");
			if (name) track.setText(textFor(name, cell));
		}
	}
}

function byLinks(kind: TrackKind, links: number[]): TrackData | null {
	const subtype = subtypeByLinks(kind, links);
	return subtype ? createTrackData(kind, subtype) : null;
}

const TRACK_BUILDERS: Partial<
	Record<Piece, (el: ActiveElement, links: number[]) => TrackData | null>
> = {
	simple: (_el, links) =>
		byLinks("straight", links) ?? byLinks("curved", links),
	points: (el) => {
		const s = switchSubtype(el.tag);
		return s ? createTrackData("switch", s) : null;
	},
	crossover: (_el, links) => byLinks("crossover", links),
	bridge: (el) => {
		const s = flyoverSubtype(el.tag);
		return s ? createTrackData("flyover", s) : null;
	},
	buffers: (_el, links) => byLinks("buffer", links.slice(1, 2)),
	continuation: (_el, links) => byLinks("exit", links.slice(1, 2)),
	gap: (_el, links) => byLinks("linked", links.slice(1, 2)),
	signal: (el, links) => {
		const end = SIGNAL_END[el.tag];
		const exit = end === undefined ? undefined : links[end];
		const s = SUBTYPES.signal.find((st) => signalFacingExit(st) === exit);
		return s
			? createTrackData("signal", s, { aspect: signalAspect(el.marker) })
			: null;
	},
	footbridge: (el) => {
		const over = el.tag === 129 || el.tag === 130;
		const vertical = el.tag === 130 || el.tag === 146;
		return createTrackData(
			"bridgeUnderpass",
			`${over ? "BRIDGE" : "UNDERPASS"}${vertical ? 2 : 1}`,
		);
	},
};

/** why: the bits of a Windows TFontStyles set, as RailOS writes it. */
const STYLE_BITS = {
	bold: 1,
	italic: 2,
	underline: 4,
	strikethrough: 8,
} as const;

const BLACK = 0x000000;
const WHITE = 0xffffff;

/**
 * why: RailOS writes a Windows colour, whose bytes run blue, green, red. Black
 * and white are what it uses for ordinary text on a light or a dark
 * background, and a value out of range names a system colour, so those keep
 * the theme's own text colour.
 */
function textColor(colour: number): string | null {
	if (colour <= BLACK || colour >= WHITE) return null;
	const hex = colour.toString(16).padStart(6, "0");
	return `#${hex.slice(4)}${hex.slice(2, 4)}${hex.slice(0, 2)}`;
}

function freeText(t: RlyText): Text {
	const has = (bit: number) => (t.style & bit) !== 0;
	const color = textColor(t.colour);
	return new Text(t.x / RAILOS_CELL_PIXELS, -t.y / RAILOS_CELL_PIXELS, t.text, {
		family: t.font,
		pointSize: t.size,
		...(has(STYLE_BITS.bold) ? { bold: true } : {}),
		...(has(STYLE_BITS.italic) ? { italic: true } : {}),
		...(has(STYLE_BITS.underline) ? { underline: true } : {}),
		...(has(STYLE_BITS.strikethrough) ? { strikethrough: true } : {}),
		...(color === null ? {} : { color }),
	});
}

const MARKER_ASPECT: Record<string, number> = {
	"3": SignalAspect.THREE_ASPECT,
	"2": SignalAspect.TWO_ASPECT,
	G: SignalAspect.SHUNT,
};

function signalAspect(marker: string): number {
	return MARKER_ASPECT[marker[0] ?? ""] ?? SignalAspect.FOUR_ASPECT;
}

/** why: RailOS stores its first link pair as path 0, which is our secondary path when that pair is the diverging rail. */
function mainRailOf(rails: readonly Rail[], tag: number): 0 | 1 {
	const [a, b] = linksOfTag(tag);
	const first = rails.find(
		(r) => pairKey(r.a, r.b) === pairKey(linkOf(a), linkOf(b)),
	);
	return first && !first.secondary ? 0 : 1;
}

function applyFigures(track: Track, el: ActiveElement): void {
	const clampSpeed = (s: number) => Math.max(10, Math.min(400, s));
	const rails = getRails(track.data.kind, track.data.subtype);
	const main = rails.length === 2 ? mainRailOf(rails, el.tag) : 0;
	if (el.lengths[main] > 0) track.setTrackMainLength(el.lengths[main]);
	if (el.speeds[main] > 0) track.setTrackMainSpeed(clampSpeed(el.speeds[main]));
	if (rails.length === 2) {
		const other = main === 0 ? 1 : 0;
		if (el.lengths[other] > 0) track.setTrackSecondaryLength(el.lengths[other]);
		if (el.speeds[other] > 0)
			track.setTrackSecondarySpeed(clampSpeed(el.speeds[other]));
	}
}

/** why: RailOS saves only the top left cell of its home view, so the size is what it shows on a 1920 × 1080 screen. */
const RAILOS_SCREEN = { columns: 116, rows: 55 };

/** why: (0, 0) is what RailOS writes when no home was ever set. */
function homeViewOf([h, v]: Rly["home"]): HomeView | null {
	if (h === 0 && v === 0) return null;
	const { gx, gy } = railosCell(h, v);
	const left = gx - 0.5;
	const top = gy + 0.5;
	return {
		left,
		bottom: top - RAILOS_SCREEN.rows,
		right: left + RAILOS_SCREEN.columns,
		top,
	};
}

/** why: these have no place in our model, so the author is told what to put back by hand. */
function droppedWarnings({ graphics }: Rly): string[] {
	const dropped: string[] = [];
	if (graphics > 0) {
		dropped.push(
			`${graphics} picture${graphics === 1 ? " was" : "s were"} not imported; RailOS keeps ${graphics === 1 ? "it" : "them"} in separate files.`,
		);
	}
	return dropped;
}

/** why: the caller decodes Latin-1; this throws InvalidRailosFileError when the text is not a railway. */
export function convertRailosRailway(text: string): RailosRailwayResult {
	const rly = readRly(text);
	if (rly.active.length === 0) {
		throw new InvalidRailosFileError("The RailOS railway has no track.");
	}
	const builder = new RailwayBuilder(rly);
	const map = builder.build();
	map.setHome(homeViewOf(rly.home));
	return {
		map,
		warnings: [...builder.warnings, ...droppedWarnings(rly)],
		counts: {
			trackElements: rly.active.length,
			otherElements: rly.inactive.length,
			labels: rly.texts.length,
		},
	};
}
