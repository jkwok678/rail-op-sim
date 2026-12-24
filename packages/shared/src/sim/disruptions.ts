export const DISRUPTION_LEVELS = [
	"none",
	"minor",
	"moderate",
	"major",
] as const;
export type DisruptionLevel = (typeof DISRUPTION_LEVELS)[number];

export type FailureKind = "points" | "signal" | "track";

/** why: a name and not a time, so the page can only say what the player may know. */
export type RepairBand =
	| "unknown"
	| "underTenMinutes"
	| "underHalfHour"
	| "underHour"
	| "underTwoHours"
	| "overTwoHours";
