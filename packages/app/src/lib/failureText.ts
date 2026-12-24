import type { FailureKind, FailureView, RepairBand } from "@rail-op-sim/shared";

const FAILURE_TEXT: Record<FailureKind, string> = {
	points: "Points failed. Repair time",
	signal: "Signal failed. Repair time",
	track: "Temporary Speed Restriction in place. Restoration time",
};

const REPAIR_TEXT: Record<RepairBand, string> = {
	unknown: "not yet known.",
	underTenMinutes: "only a few minutes.",
	underHalfHour: "30 minutes or less.",
	underHour: "30 minutes to an hour.",
	underTwoHours: "1 to 2 hours.",
	overTwoHours: "over 2 hours.",
};

export const failureText = ({
	kind,
	repair,
}: Pick<FailureView, "kind" | "repair">): string =>
	`${FAILURE_TEXT[kind]} ${REPAIR_TEXT[repair]}`;
