import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
	analyseTimetable,
	convertRailosRailway,
	convertRailosTimetable,
	formatSimTime,
	getLocationNames,
} from "@rail-op-sim/shared";
import { expect, it } from "vitest";

const read = (name: string) =>
	readFileSync(
		fileURLToPath(new URL(`../../../../../test-data/${name}`, import.meta.url)),
		"latin1",
	);

const SAME_MINUTE = { arrivals: 0, departures: 0 };

function leaValley() {
	const { timetable } = convertRailosTimetable(
		read("Lea Valley Lines 2022.ttb"),
		{ title: "Lea Valley" },
	);
	const { map } = convertRailosRailway(read("Lea Valley.rly"));
	return { timetable, map };
}

it("finds where Lea Valley has more trains than platforms, in well under a second", () => {
	const { timetable, map } = leaValley();
	const start = performance.now();
	const { arrivals, departures, occupancy } = analyseTimetable(timetable, map, {
		arrivals: 3,
		departures: 3,
	});
	expect(performance.now() - start).toBeLessThan(1000);

	for (const [{ rows }, starred] of [
		[arrivals, 48],
		[departures, 46],
	] as const) {
		expect(rows.filter((row) => row.platforms === null)).toEqual([]);
		expect(rows.filter((row) => row.full)).toHaveLength(starred);
		const spans = rows.map(({ trains }) => {
			const times = trains.map((train) => train.time);
			return Math.max(...times) - Math.min(...times);
		});
		expect(Math.max(...spans)).toBe(3 * 60);
	}

	const names = new Set(getLocationNames(map));
	expect(occupancy.filter((row) => !names.has(row.location))).toEqual([]);
	expect(occupancy.filter((row) => row.platforms === null)).toEqual([]);
	expect(
		occupancy
			.filter((row) => row.overfull)
			.map(
				({ location, from, trains, platforms }) =>
					`${location} ${formatSimTime(from)}: ${trains.length} trains, ${platforms}`,
			),
	).toEqual([
		"Broxbourne Down Loop 07:42: 2 trains, 1",
		"Chingford 20:02: 4 trains, 3",
		"Chingford 20:03: 4 trains, 3",
		"Chingford 20:15: 4 trains, 3",
		"Chingford 20:17: 4 trains, 3",
		"Hertford East 21:01: 3 trains, 2",
		"Hertford East 21:03: 3 trains, 2",
		"Hertford East 27:59: 3 trains, 2",
	]);
});

it("questions only empty trains and freight in Lea Valley", () => {
	const { timetable, map } = leaValley();
	const { directions } = analyseTimetable(timetable, map, SAME_MINUTE);
	const counts = new Map<string, number>();
	for (const { check, location } of directions) {
		const key = `${check} ${location}`;
		counts.set(key, (counts.get(key) ?? 0) + 1);
	}
	expect([...counts].sort()).toEqual([
		["changeMayBeUnneeded Broxbourne Down Loop", 7],
		["changeMayBeUnneeded Chingford", 22],
		["changeMayBeUnneeded London Fields", 2],
		["changeMayBeUnneeded Stratford", 2],
	]);
});

it("finds a change of direction taken out of Lea Valley", () => {
	const { timetable, map } = leaValley();
	const services = timetable.services.map((service) => ({
		...service,
		actions: service.actions.filter(({ kind }) => kind !== "changeDirection"),
	}));
	const { directions } = analyseTimetable(
		{ ...timetable, services },
		map,
		SAME_MINUTE,
	);
	expect(directions).toHaveLength(150);
	expect(new Set(directions.map(({ check }) => check))).toEqual(
		new Set(["changeMayBeMissing"]),
	);
});
