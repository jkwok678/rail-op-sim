import {
	type BarrierState,
	getRails,
	SignalAspect,
	type SimView,
	SwitchType,
} from "@rail-op-sim/shared";
import { SHUNT_SVG_MAP, SVG_MAP } from "#/lib/svgMap";
import { signalLamp } from "#/renderer/operateGeometry";

/**
 * why: matches RailOS (`SigTable` and `PlotPoints`): a lit aspect, or gapped
 * points plus the rail they lie for. Pure, so it tests without pixi. Files
 * are drawn bottom to top in place of the cell's usual art.
 */

const pairKey = (a: number, b: number): string =>
	a < b ? `${a}-${b}` : `${b}-${a}`;

/**
 * why: RailOS's fillet table (TrackUnit.cpp). First the straight or left-fork
 * rail, then the diverging or right-fork one. Our link numbers are not that order.
 */
const FILLET_LINKS: Partial<
	Record<SwitchType, [[number, number], [number, number]]>
> = {
	SWITCHTIGHT1: [
		[3, 5],
		[3, 1],
	],
	SWITCHTIGHT2: [
		[5, 3],
		[5, 1],
	],
	SWITCHTIGHT3: [
		[3, 5],
		[3, 7],
	],
	SWITCHTIGHT4: [
		[5, 3],
		[5, 7],
	],
	SWITCHTIGHT5: [
		[7, 1],
		[7, 3],
	],
	SWITCHTIGHT6: [
		[7, 1],
		[7, 5],
	],
	SWITCHTIGHT7: [
		[1, 7],
		[1, 3],
	],
	SWITCHTIGHT8: [
		[1, 7],
		[1, 5],
	],
	SWITCH1: [
		[3, 5],
		[3, 2],
	],
	SWITCH2: [
		[5, 3],
		[5, 0],
	],
	SWITCH3: [
		[3, 5],
		[3, 8],
	],
	SWITCH4: [
		[5, 3],
		[5, 6],
	],
	SWITCH5: [
		[7, 1],
		[7, 0],
	],
	SWITCH6: [
		[7, 1],
		[7, 2],
	],
	SWITCH7: [
		[1, 7],
		[1, 6],
	],
	SWITCH8: [
		[1, 7],
		[1, 8],
	],
	SWITCH9: [
		[8, 0],
		[8, 1],
	],
	SWITCH10: [
		[6, 2],
		[6, 1],
	],
	SWITCH11: [
		[2, 6],
		[2, 7],
	],
	SWITCH12: [
		[0, 8],
		[0, 7],
	],
	SWITCH13: [
		[8, 0],
		[8, 3],
	],
	SWITCH14: [
		[6, 2],
		[6, 5],
	],
	SWITCH15: [
		[2, 6],
		[2, 3],
	],
	SWITCH16: [
		[0, 8],
		[0, 5],
	],
	SWITCHSPLIT1: [
		[3, 2],
		[3, 8],
	],
	SWITCHSPLIT2: [
		[5, 6],
		[5, 0],
	],
	SWITCHSPLIT3: [
		[2, 7],
		[2, 3],
	],
	SWITCHSPLIT4: [
		[6, 1],
		[6, 5],
	],
	SWITCHSPLIT5: [
		[8, 3],
		[8, 1],
	],
	SWITCHSPLIT6: [
		[0, 5],
		[0, 7],
	],
	SWITCHSPLIT7: [
		[7, 0],
		[7, 2],
	],
	SWITCHSPLIT8: [
		[1, 8],
		[1, 6],
	],
};

/**
 * why: a rail takes the fillet that joins the same two links. SWITCHSPLIT3–6
 * pair their links differently from RailOS, so an unmatched rail takes the one left over.
 */
const FILLETED_SWITCHES = Object.values(SwitchType).flatMap((subtype) => {
	const fillets = FILLET_LINKS[subtype];
	return fillets ? [{ subtype, fillets }] : [];
});

const FILLET_BY_RAIL: Record<string, Map<string, 0 | 1>> = Object.fromEntries(
	FILLETED_SWITCHES.map(({ subtype, fillets }) => {
		const keys = fillets.map(([a, b]) => pairKey(a, b));
		const rails = getRails("switch", subtype).map((r) => pairKey(r.a, r.b));
		const byRail = new Map<string, 0 | 1>();
		for (const rail of rails) {
			const i = keys.indexOf(rail);
			if (i === 0 || i === 1) byRail.set(rail, i);
		}
		for (const rail of rails) {
			if (byRail.has(rail)) continue;
			const taken = new Set(byRail.values());
			byRail.set(rail, taken.has(0) ? 1 : 0);
		}
		return [subtype, byRail];
	}),
);

const stem = (file: string): string => file.replace(/\.svg$/, "");

export function signalArt(
	subtype: string,
	aspect: number,
	capability: number,
	callingOn = false,
): string[] | null {
	const lamp = signalLamp(aspect, capability);
	if (capability === SignalAspect.SHUNT) {
		const red = SHUNT_SVG_MAP[subtype];
		if (!red) return null;
		return [
			lamp === "red" && !callingOn
				? red
				: red.replace(/Red\.svg$/, "White.svg"),
		];
	}
	const base = SVG_MAP[subtype];
	if (!base || !subtype.startsWith("SIGNAL")) return null;
	if (callingOn) {
		return [base, `${stem(base)}CallingOn.svg`];
	}
	switch (lamp) {
		case "red":
			return [base];
		case "yellow":
			return [`${stem(base)}Yellow.svg`];
		case "doubleYellow":
			return [`${stem(base)}DoubleYellow.svg`];
		default:
			return [`${stem(base)}Green.svg`];
	}
}

const SWITCH_FILE = /^(switchTight|switchSplit|switch)(\d+)\.svg$/;

/** why: gapped points first, then the rail they lie for. Null when the subtype or rail is unknown. */
export function pointsArt(
	subtype: string,
	a: number,
	b: number,
): string[] | null {
	const match = SVG_MAP[subtype]?.match(SWITCH_FILE);
	const fillet = FILLET_BY_RAIL[subtype]?.get(pairKey(a, b));
	if (!match || fillet === undefined) return null;
	const [, family, n] = match;
	const split = family === "switchSplit";
	const leg =
		fillet === 0
			? split
				? "LeftFork"
				: "Straight"
			: split
				? "RightFork"
				: "Diverging";
	return [`${family}Gapped${n}.svg`, `${family}${leg}${n}.svg`];
}

/** why: the same key the track layer uses for its sprites, so the two maps line up. */
const cellKey = (gx: number, gy: number): string => `${gx},${gy}`;

/** why: cells left out keep their usual art, so a steady signal is not redrawn. */
export function operateArt(view: SimView | null): Map<string, string[]> {
	const art = new Map<string, string[]>();
	if (!view) return art;
	for (const s of view.signals) {
		const files = signalArt(s.subtype, s.aspect, s.aspects, s.callingOn);
		if (files) art.set(cellKey(s.gx, s.gy), files);
	}
	for (const p of view.points) {
		const files = pointsArt(p.subtype, p.a, p.b);
		if (files) art.set(cellKey(p.gx, p.gy), files);
	}
	return art;
}

/**
 * why: RailOS turns lowered barriers to lie along the track, and only on the
 * outer sides of a multi-track crossing. Null for a diagonal, which has no art.
 */
export function openCrossingTile(
	subtype: string,
	index: number,
	count: number,
): string | null {
	// why: H/V name the track, so a horizontal track's lowered barriers are the vertical crossing's art.
	const family =
		subtype === "STRAIGHTH"
			? { only: "V", first: "VTop", last: "VBottom" }
			: subtype === "STRAIGHTV"
				? { only: "H", first: "HLeft", last: "HRight" }
				: null;
	if (!family) return null;
	const part =
		count === 1
			? family.only
			: index === 0
				? family.first
				: index === count - 1
					? family.last
					: "Plain";
	return `levelCrossing${part}.svg`;
}

/** why: down stays open to trains; while moving, RailOS flashes that art with the phase. */
const showsOpen = (barriers: BarrierState, flashOn: boolean): boolean =>
	barriers === "down" ||
	((barriers === "lowering" || barriers === "raising") && flashOn);

/** why: barriers up keep the usual art. Down, or mid-move on the flash phase, shows the open-to-trains tile. */
export function crossingArt(
	view: SimView | null,
	flashOn: boolean,
): Map<string, string> {
	const art = new Map<string, string>();
	if (!view) return art;
	for (const lc of view.levelCrossings) {
		if (!showsOpen(lc.barriers, flashOn)) continue;
		lc.cells.forEach(({ gx, gy }, i) => {
			const file = openCrossingTile(lc.subtype, i, lc.cells.length);
			if (file) art.set(cellKey(gx, gy), file);
		});
	}
	return art;
}

export const crossingsChanging = (view: SimView | null): boolean =>
	view?.levelCrossings.some(
		(lc) => lc.barriers === "lowering" || lc.barriers === "raising",
	) ?? false;

function addSignalVariants(
	files: Set<string>,
	subtype: string,
	capability: number,
): void {
	for (let aspect = 0; aspect <= 3; aspect++) {
		for (const co of [false, true]) {
			for (const f of signalArt(subtype, aspect, capability, co) ?? []) {
				files.add(f);
			}
		}
	}
}

function collectSignalArtFiles(files: Set<string>): void {
	for (const subtype of Object.keys(SHUNT_SVG_MAP)) {
		for (const capability of [1, 2, 3, 4]) {
			addSignalVariants(files, subtype, capability);
		}
	}
}

function collectPointArtFiles(files: Set<string>): void {
	for (const { subtype } of FILLETED_SWITCHES) {
		for (const r of getRails("switch", subtype)) {
			for (const f of pointsArt(subtype, r.a, r.b) ?? []) files.add(f);
		}
	}
}

function collectCrossingArtFiles(files: Set<string>): void {
	for (const subtype of ["STRAIGHTH", "STRAIGHTV"]) {
		for (const [i, n] of [
			[0, 1],
			[0, 3],
			[1, 3],
			[2, 3],
		] as const) {
			const f = openCrossingTile(subtype, i, n);
			if (f) files.add(f);
		}
	}
}

/** why: preloaded before operating, so the first aspect change does not wait on a fetch. */
export const OPERATE_ART_FILES: readonly string[] = (() => {
	const files = new Set<string>();
	collectSignalArtFiles(files);
	collectPointArtFiles(files);
	collectCrossingArtFiles(files);
	return [...files];
})();
