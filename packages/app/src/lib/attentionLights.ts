import type { SimView, TrainView } from "@rail-op-sim/shared";

/**
 * why: RailOS `InterfaceUnit.cpp` order, top to bottom. A train-failed light
 * joins after SPAD when failures exist (PARITY_PLAN B2).
 */
export const ATTENTION_LIGHTS = [
	"crash",
	"derail",
	"spad",
	"callOn",
	"signalStop",
	"buffers",
	"crossing",
] as const;

export type AttentionLight = (typeof ATTENTION_LIGHTS)[number];

type TrainLight = Exclude<AttentionLight, "crossing">;

/**
 * why: RailOS reads one background colour per train, so a train raises at most
 * one light, the first that fits (`TrainUnit.cpp:10507`). A crash hides a
 * derail, which hides a SPAD, and so on.
 *
 * Buffers raise attention only for a train on its timetable: it has stopped
 * somewhere it was not due, or it is due to leave and cannot (`TrainUnit.cpp:1246`,
 * `:1268`). A signaller-driven stop at buffers is the plain buffer colour.
 */
export function trainAttention(train: TrainView): TrainLight | null {
	if (train.status === "crashed") return "crash";
	if (train.status === "derailed") return "derail";
	if (train.status === "spad") return "spad";
	if (train.status !== "waiting") return null;
	if (train.callingOnAllowed) return "callOn";
	if (train.wait === "signal") return "signalStop";
	if (train.wait === "buffers" && !train.signallerControl) return "buffers";
	return null;
}

/** why: a light shows while anything is in its state, so only presence matters. */
export function attentionLights(view: SimView | null): Set<AttentionLight> {
	const lit = new Set<AttentionLight>();
	if (!view) return lit;
	for (const train of view.trains) {
		const light = trainAttention(train);
		if (light) lit.add(light);
	}
	if (view.levelCrossings.some((lc) => lc.forgotten)) lit.add("crossing");
	return lit;
}
