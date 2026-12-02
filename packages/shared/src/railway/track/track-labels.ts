import { isOneOf } from "../../util/is-one-of";
import { SignalAspect, type SignalAspectValue } from "./signal-aspects";
import type { TrackKind } from "./track-data";

// why: kindToLabel emits serializer names ("StraightTrack"); the UI must not show those.

export interface TrackKindLabels {
	short: string;
	phrase: string;
}

const TRACK_KIND_LABELS: Record<TrackKind, TrackKindLabels> = {
	straight: { short: "Straight", phrase: "straight track" },
	curved: { short: "Curved", phrase: "curved track" },
	switch: { short: "Switch", phrase: "switch" },
	signal: { short: "Signal", phrase: "signal" },
	buffer: { short: "Buffer", phrase: "buffer" },
	exit: { short: "Exit", phrase: "exit track" },
	directed: { short: "Directed", phrase: "directed track" },
	crossover: { short: "Crossover", phrase: "crossover" },
	flyover: { short: "Flyover", phrase: "flyover" },
	linked: { short: "Linked", phrase: "linked track" },
	bridgeUnderpass: {
		short: "Bridge / Underpass",
		phrase: "bridge / underpass",
	},
};

export function kindToShortLabel(kind: TrackKind): string {
	return TRACK_KIND_LABELS[kind].short;
}

export function kindToPhrase(kind: TrackKind): string {
	return TRACK_KIND_LABELS[kind].phrase;
}

const SIGNAL_ASPECT_LABELS: Record<SignalAspectValue, string> = {
	[SignalAspect.FOUR_ASPECT]: "4-aspect",
	[SignalAspect.THREE_ASPECT]: "3-aspect",
	[SignalAspect.TWO_ASPECT]: "2-aspect",
	[SignalAspect.SHUNT]: "Shunt",
};

const SIGNAL_ASPECT_VALUES = [
	SignalAspect.FOUR_ASPECT,
	SignalAspect.THREE_ASPECT,
	SignalAspect.TWO_ASPECT,
	SignalAspect.SHUNT,
] as const satisfies readonly SignalAspectValue[];

/** why: a hand-edited save can store an aspect outside the enum, and that still has to render. */
export function aspectToLabel(aspect: number): string {
	if (!isOneOf(SIGNAL_ASPECT_VALUES, aspect)) return `${aspect}-aspect`;
	return SIGNAL_ASPECT_LABELS[aspect];
}

/** why: every real aspect is truthy, so a truthiness check labelled every signal "(shunt)". */
export function subtypeWithAspect(subtype: string, aspect?: number): string {
	return aspect === undefined
		? subtype
		: `${subtype} (${aspectToLabel(aspect)})`;
}
