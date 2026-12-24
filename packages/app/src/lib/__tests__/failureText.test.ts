import type { RepairBand } from "@rail-op-sim/shared";
import { expect, it } from "vitest";
import { failureText } from "#/lib/failureText";

it.each<[RepairBand, string]>([
	["unknown", "not yet known."],
	["underTenMinutes", "only a few minutes."],
	["underHalfHour", "30 minutes or less."],
	["underHour", "30 minutes to an hour."],
	["underTwoHours", "1 to 2 hours."],
	["overTwoHours", "over 2 hours."],
])("says how long failed points will take: %s", (repair, text) => {
	expect(failureText({ kind: "points", repair })).toBe(
		`Points failed. Repair time ${text}`,
	);
});
