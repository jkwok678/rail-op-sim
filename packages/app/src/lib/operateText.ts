import { isWrecked, type RunState, type TrainView } from "@rail-op-sim/shared";

/** why: kept pure so the panel's wording tests as a table. */

export function runLabel(run: RunState | undefined): string {
	switch (run) {
		case "running":
			return "Running";
		case "paused":
			return "Paused";
		case "prestart":
			return "Ready to start";
		default:
			return "Loading";
	}
}

/** why: ⅛, ¼ and ½ are written as fractions, and 1/16 has no single glyph; every other speed is a plain multiple. */
export function speedLabel(speed: number): string {
	if (speed === 0.0625) return "×1/16";
	if (speed === 0.125) return "×⅛";
	if (speed === 0.25) return "×¼";
	if (speed === 0.5) return "×½";
	return `×${speed}`;
}

const WAITING: Record<NonNullable<TrainView["wait"]>, string> = {
	signal: "At signal",
	train: "Behind train",
	buffers: "At buffers",
	station: "At platform",
	signaller: "Signaller hold",
	power: "No power",
};

/** why: a wreck or a passed signal matters more than the failure, as in RailOS. */
export const showsFailure = (train: TrainView): boolean =>
	train.failed && train.status !== "spad" && !isWrecked(train);

export function trainStatusLabel(train: TrainView): string {
	if (showsFailure(train)) return "Failed";
	switch (train.status) {
		case "running":
			return `${Math.round(train.speedKmh)} km/h`;
		case "dwelling":
			return "At platform";
		case "waiting":
			return train.wait ? WAITING[train.wait] : "Waiting";
		case "spad":
			return "SPAD";
		case "crashed":
			return "Crashed";
		case "derailed":
			return "Derailed";
		case "finished":
			return "Finished";
	}
}

export function needsAttention(train: TrainView): boolean {
	return (
		train.signallerControl ||
		train.failed ||
		train.status === "spad" ||
		isWrecked(train) ||
		(train.status === "waiting" &&
			(train.wait === "signal" || train.wait === "power"))
	);
}
