export const DISRUPTION_LEVELS = [
	"none",
	"minor",
	"moderate",
	"major",
] as const;
export type DisruptionLevel = (typeof DISRUPTION_LEVELS)[number];
