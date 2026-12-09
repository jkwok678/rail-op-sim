import {
	deserializeMap,
	getConnectivityReport,
	hasErrors,
	Map as RailMap,
	validateTimetable,
} from "@rail-op-sim/shared";
import { describe, expect, it } from "vitest";
import { loadScenario } from "#/lib/welcomeActions";
import { SCENARIOS } from "#/scenarios";

describe.each(SCENARIOS)("$name", (scenario) => {
	it("names a default timetable it has", () => {
		expect(scenario.timetables.map((t) => t.id)).toContain(
			scenario.defaultTimetable,
		);
	});

	it.each(scenario.timetables)(
		"$label loads onto a complete railway with no timetable errors",
		async (entry) => {
			const { railway, timetable } = await loadScenario(scenario, entry.id);
			const map = new RailMap();
			deserializeMap(railway.map, map);
			expect(getConnectivityReport(map).complete).toBe(true);
			expect(timetable.timetable.services).toHaveLength(entry.services);
			expect(hasErrors(validateTimetable(timetable.timetable, map))).toBe(
				false,
			);
		},
	);

	it("refuses a timetable it does not have", async () => {
		await expect(loadScenario(scenario, "nope")).rejects.toThrow(
			/no timetable/,
		);
	});
});
