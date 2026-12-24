import { describe, expect, it } from "vitest";
import { timetableSpreadsheet } from "../spreadsheet";
import { parseSimTime as t } from "../time";
import type { Service } from "../types";
import type { CellLookup } from "../workingLines";
import { TRAIN, timetable } from "./fixtures";

const lookup: CellLookup = ({ gx }) => ({
	name: gx === 0 ? 'Northgate, "Up"' : null,
	isExit: gx === 0,
});
const repeat = { intervalMinutes: 60, headcodeIncrement: 1, count: 1 };
const start = { rear: { gx: 0, gy: 0 }, front: { gx: 1, gy: 0 } };

const rowsOf = (...services: Service[]) =>
	timetableSpreadsheet(timetable(services), lookup).split("\r\n").slice(2);

describe("timetableSpreadsheet", () => {
	it("writes a small timetable as RailOS does, in list order", () => {
		const csv = timetableSpreadsheet(
			{
				...timetable([
					{
						ref: "2B01",
						description: "Gamma to Delta",
						actions: [
							{ kind: "startNewService", time: t("06:35"), fromRef: "1A01" },
							{ kind: "stop", location: "Gamma", depart: t("06:40") },
							{ kind: "stop", location: "Delta", arrive: t("06:50") },
							{ kind: "finishRemainHere" },
						],
					},
					{
						ref: "1A01",
						description: "Northgate to Gamma",
						train: TRAIN,
						repeat: { ...repeat, count: 2 },
						actions: [
							{ kind: "startNew", time: t("06:00"), ...start },
							{
								kind: "stop",
								location: "Beta",
								arrive: t("06:20"),
								depart: t("06:25"),
							},
							{ kind: "stop", location: "Gamma", arrive: t("06:30") },
							{ kind: "finishNewService", time: t("06:35"), nextRef: "2B01" },
						],
					},
				]),
				title: "Sundays",
			},
			lookup,
		);
		expect(csv.split("\r\n")).toEqual([
			'\uFEFF"Timetable: Sundays;  Start time: 05:00"',
			"",
			"Gamma to Delta",
			",2B01",
			"",
			"New service at Gamma from,1A01 at 06:35",
			"Departs from Gamma,06:40",
			"Arrives at Delta,06:50",
			"Terminates at Delta,06:50",
			"",
			"",
			'"Northgate to Gamma; Mass 200Te; Power 2000kW; Brake force 100Te; Maximum speed 120 km/h"',
			",1A01,1A02,1A03",
			"",
			'"Enters at Northgate, ""Up""",06:00,07:00,08:00',
			"Arrives at Beta,06:20,07:20,08:20",
			"Departs from Beta,06:25,07:25,08:25",
			"Arrives at Gamma,06:30,07:30,08:30",
			"At Gamma forms new service,2B01 at 06:35,2B01 at 07:35,2B01 at 08:35",
			"",
			"",
			"",
		]);
	});

	it("names a shuttle's rows after its first run, and says where its last run ends", () => {
		expect(
			rowsOf(
				{
					ref: "2S10",
					repeat,
					actions: [
						{
							kind: "startNewShuttle",
							time: t("06:00"),
							...start,
							otherRef: "2S50",
						},
						{ kind: "stop", location: "Alpha", depart: t("06:05") },
						{
							kind: "finishShuttleRemainHere",
							time: t("06:55"),
							otherRef: "2S50",
						},
					],
				},
				{ ref: "2S50", repeat, actions: [] },
			).slice(0, 6),
		).toEqual([
			"",
			",2S10,2S11",
			"",
			'"Enters at Northgate, ""Up""",06:00,2S50 at 07:00',
			"Departs from Alpha,06:05,07:05",
			"At Alpha forms new service,2S51 at 06:55,End at 07:55",
		]);
	});

	it.each([
		["leaves out a figure of nought", "Wagons", "Wagons; Mass 41Te"],
		["says nothing of a train with no description", undefined, ""],
	])("%s", (_, description, expected) => {
		const train = {
			...TRAIN,
			massTonnes: 40.6,
			powerKw: 0,
			brakeForceTonnes: 0,
			maxSpeedKmh: 0,
		};
		const [row] = rowsOf({
			ref: "1A01",
			train,
			actions: [],
			...(description === undefined ? {} : { description }),
		});
		expect(row).toBe(expected && `"${expected}"`);
	});
});
