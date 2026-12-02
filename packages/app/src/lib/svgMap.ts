import { SignalAspect, type SignalAspectValue } from "@rail-op-sim/shared";

/**
 * why: filenames are camelCase and do not match the UPPERCASE enum values, so
 * an explicit map is required. A missing entry fails the build rather than
 * rendering a blank tile.
 */

function numbered(
	enumPrefix: string,
	filePrefix: string,
	count: number,
): Record<string, string> {
	const out: Record<string, string> = {};
	for (let i = 1; i <= count; i++) {
		out[`${enumPrefix}${i}`] = `${filePrefix}${i}.svg`;
	}
	return out;
}

export const SVG_MAP: Record<string, string> = {
	STRAIGHTH: "straightH.svg",
	STRAIGHTV: "straightV.svg",
	STRAIGHTLEFTUP: "straightLeftUp.svg",
	STRAIGHTRIGHTUP: "straightRightUp.svg",

	// why: the files are named "direct", not "directed".
	DIRECTEDLEFT: "directLeft.svg",
	DIRECTEDRIGHT: "directRight.svg",
	DIRECTEDUP: "directUp.svg",
	DIRECTEDDOWN: "directDown.svg",
	DIRECTEDRIGHTUP: "directRightUp.svg",
	DIRECTEDLEFTUP: "directLeftUp.svg",
	DIRECTEDLEFTDOWN: "directLeftDown.svg",
	DIRECTEDRIGHTDOWN: "directRightDown.svg",

	...numbered("TIGHTCURVE", "tightCurve", 4),
	...numbered("CURVE", "curve", 8),

	// why: the base key is the paired "Set" art. Placement and an unpaired link render Unset.
	LINKLEFT: "linkLeftSet.svg",
	LINKRIGHT: "linkRightSet.svg",
	LINKDOWN: "linkDownSet.svg",
	LINKUP: "linkUpSet.svg",
	LINKLEFTUP: "linkLeftUpSet.svg",
	LINKRIGHTUP: "linkRightUpSet.svg",
	LINKLEFTDOWN: "linkLeftDownSet.svg",
	LINKRIGHTDOWN: "linkRightDownSet.svg",

	EXITLEFT: "exitLeft.svg",
	EXITRIGHT: "exitRight.svg",
	EXITDOWN: "exitDown.svg",
	EXITUP: "exitUp.svg",
	EXITLEFTUP: "exitLeftUp.svg",
	EXITRIGHTUP: "exitRightUp.svg",
	EXITLEFTDOWN: "exitLeftDown.svg",
	EXITRIGHTDOWN: "exitRightDown.svg",

	BUFFERLEFT: "bufferLeft.svg",
	BUFFERRIGHT: "bufferRight.svg",
	BUFFERDOWN: "bufferDown.svg",
	BUFFERUP: "bufferUp.svg",
	BUFFERLEFTUP: "bufferLeftUp.svg",
	BUFFERRIGHTUP: "bufferRightUp.svg",
	BUFFERLEFTDOWN: "bufferLeftDown.svg",
	BUFFERRIGHTDOWN: "bufferRightDown.svg",

	SIGNALLEFT: "signalLeft.svg",
	SIGNALRIGHT: "signalRight.svg",
	SIGNALDOWN: "signalDown.svg",
	SIGNALUP: "signalUp.svg",
	SIGNALLEFTUP: "signalLeftUp.svg",
	SIGNALRIGHTUP: "signalRightUp.svg",
	SIGNALLEFTDOWN: "signalLeftDown.svg",
	SIGNALRIGHTDOWN: "signalRightDown.svg",

	// why: the default is the solid "Set" deck. Unset is a separate key.
	BRIDGE1: "bridgeSet1.svg",
	BRIDGE2: "bridgeSet2.svg",
	UNDERPASS1: "underpassSet1.svg",
	UNDERPASS2: "underpassSet2.svg",

	...numbered("SWITCHTIGHT", "switchTight", 8),
	...numbered("SWITCHSPLIT", "switchSplit", 8),
	...numbered("SWITCH", "switch", 16),

	...numbered("CROSSOVER", "crossover", 6),

	...numbered("FLYOVER", "flyover", 12),

	NAMEDLOCATION_SET: "namedLocationSet.svg",
	NAMEDLOCATION_UNSET: "namedLocationUnset.svg",

	CONCOURSE_SET: "concourseSet.svg",
	CONCOURSE_UNSET: "concourseUnset.svg",

	// why: parapets are always solid. There is no Set/Unset pair.
	...numbered("PARAPET", "parapet", 28),

	PLATFORM_LEFT_SET: "platformLeftSet.svg",
	PLATFORM_LEFT_UNSET: "platformLeftUnset.svg",
	PLATFORM_RIGHT_SET: "platformRightSet.svg",
	PLATFORM_RIGHT_UNSET: "platformRightUnset.svg",
	PLATFORM_UP_SET: "platformUpSet.svg",
	PLATFORM_UP_UNSET: "platformUpUnset.svg",
	PLATFORM_DOWN_SET: "platformDownSet.svg",
	PLATFORM_DOWN_UNSET: "platformDownUnset.svg",

	LINKLEFT_UNSET: "linkLeftUnset.svg",
	LINKRIGHT_UNSET: "linkRightUnset.svg",
	LINKDOWN_UNSET: "linkDownUnset.svg",
	LINKUP_UNSET: "linkUpUnset.svg",
	LINKLEFTUP_UNSET: "linkLeftUpUnset.svg",
	LINKRIGHTUP_UNSET: "linkRightUpUnset.svg",
	LINKLEFTDOWN_UNSET: "linkLeftDownUnset.svg",
	LINKRIGHTDOWN_UNSET: "linkRightDownUnset.svg",

	BRIDGE1_UNSET: "bridgeUnset1.svg",
	BRIDGE2_UNSET: "bridgeUnset2.svg",
	UNDERPASS1_UNSET: "underpassUnset1.svg",
	UNDERPASS2_UNSET: "underpassUnset2.svg",

	// why: the bare key is the palette icon. H and V are the in-canvas overlays.
	LEVELCROSSING: "levelCrossingIcon.svg",
	LEVELCROSSING_H: "levelCrossingH.svg",
	LEVELCROSSING_V: "levelCrossingV.svg",

	// why: not its own SVG. A placeholder key so store state can name a text entry.
	TEXT_ENTRY: "namedLocationSet.svg",
};

function svgUrlFor(subtype: string): string | null {
	const filename = SVG_MAP[subtype];
	if (!filename) return null;
	// why: relative to the configured base, so the app works under a subpath.
	const base = import.meta.env.BASE_URL ?? "/";
	return `${base}graphics/${filename}`;
}

const rawCache = new Map<string, Promise<string>>();

function fetchRawSvg(url: string): Promise<string> {
	let pending = rawCache.get(url);
	if (!pending) {
		pending = fetch(url).then((res) => {
			if (!res.ok) {
				throw new Error(`Failed to load SVG ${url}: ${res.status}`);
			}
			return res.text();
		});
		// why: a rejected fetch is not cached, so a later try can succeed.
		pending.catch(() => rawCache.delete(url));
		rawCache.set(url, pending);
	}
	return pending;
}

export function loadRawSvg(subtype: string): Promise<string> {
	const url = svgUrlFor(subtype);
	if (!url) {
		return Promise.reject(new Error(`No SVG mapped for subtype: ${subtype}`));
	}
	return fetchRawSvg(url);
}

/** why: shunt signals use ground position lights, not the main signal posts. */
export const SHUNT_SVG_MAP: Record<string, string> = {
	SIGNALLEFT: "shuntLeftRed.svg",
	SIGNALRIGHT: "shuntRightRed.svg",
	SIGNALDOWN: "shuntDownRed.svg",
	SIGNALUP: "shuntUpRed.svg",
	SIGNALLEFTUP: "shuntLeftUpRed.svg",
	SIGNALRIGHTUP: "shuntRightUpRed.svg",
	SIGNALLEFTDOWN: "shuntLeftDownRed.svg",
	SIGNALRIGHTDOWN: "shuntRightDownRed.svg",
};

export const ASPECT_SVG_MAP: Record<SignalAspectValue, string> = {
	[SignalAspect.FOUR_ASPECT]: "aspect4.svg",
	[SignalAspect.THREE_ASPECT]: "aspect3.svg",
	[SignalAspect.TWO_ASPECT]: "aspect2.svg",
	[SignalAspect.SHUNT]: "aspectShunt.svg",
};

/** why: aspect previews are not subtypes, so they bypass {@link SVG_MAP}. */
export function loadRawSvgByFilename(filename: string): Promise<string> {
	const base = import.meta.env.BASE_URL ?? "/";
	return fetchRawSvg(`${base}graphics/${filename}`);
}
