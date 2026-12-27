import { describe, expect, it } from "vitest";
import railwayFile from "../../../../../test-data/Lea Valley.rly?raw";
import timetableFile from "../../../../../test-data/Lea Valley Lines 2022.ttb?raw";
import { Concourse, NamedLocation } from "../../railway/element";
import { Map_ } from "../../railway/map/map";
import {
	convertRailosRailway,
	convertRailosTimetable,
} from "../../railway/railos";
import { createEmptyTimetable } from "../../railway/timetable/serialization";
import type { Service, Timetable } from "../../railway/timetable/types";
import {
	CELL,
	line,
	linkedLine,
	nameCells,
	place,
	TRAIN,
	t,
} from "../../sim/__tests__/fixtures";
import {
	checkReport,
	DEFAULT_CHECK_REPORT_LIMIT,
	DEFAULT_CLASH_RANGES,
} from "../check-report";

function makeService(
	ref: string,
	actions: Service["actions"],
	train = TRAIN,
): Service {
	return { ref, train, actions };
}

function makeTimetable(services: Service[], startTime = t("06:00")): Timetable {
	return { version: 1, startTime, services };
}

function doubleStationMap(): Map_ {
	const map = new Map_();
	for (const gy of [0, 1]) {
		place(map, 0, gy, "exit", "EXITLEFT");
		place(map, 1, gy, "straight", "STRAIGHTH");
		place(map, 2, gy, "straight", "STRAIGHTH", true);
		place(map, 3, gy, "straight", "STRAIGHTH");
		place(map, 4, gy, "exit", "EXITRIGHT");
		nameCells(map, [2], "Alpha", gy);
		for (let gx = 0; gx <= 4; gx++) {
			map.getTrackAt(gx * CELL, gy * CELL)?.addPreferredDirection(3, 5);
		}
	}
	// why: a single-platform Beta station on gy = 2 guarantees Beta sorts after Alpha alphabetically.
	place(map, 0, 2, "exit", "EXITLEFT");
	place(map, 1, 2, "straight", "STRAIGHTH");
	place(map, 2, 2, "straight", "STRAIGHTH", true);
	place(map, 3, 2, "straight", "STRAIGHTH");
	place(map, 4, 2, "exit", "EXITRIGHT");
	nameCells(map, [2], "Beta", 2);
	for (let gx = 0; gx <= 4; gx++) {
		map.getTrackAt(gx * CELL, 2 * CELL)?.addPreferredDirection(3, 5);
	}
	map.makeTrackList();
	return map;
}

describe("checkReport", () => {
	it("reports an empty map as disconnected and skips analysis", () => {
		const map = new Map_();
		const report = checkReport(map, createEmptyTimetable(t("06:00")));

		expect(report.ok).toBe(false);
		expect(report.readyToOperate).toBe(false);
		expect(report.connectivity.total).toBe(0);
		expect(report.connectivity.connected).toBe(false);
		expect(report.connectivity.complete).toBe(false);
		expect(report.analysis).toBeNull();
		expect(report.analysisSkippedReason).toBe(
			"Skipped because the railway is not connected.",
		);
		expect(report.validation.warningCount).toBeGreaterThanOrEqual(1);
		expect(report.validation.byCode["no-services"]).toBe(1);
		expect(report.validation.byCode["railway-incomplete"]).toBe(1);
	});

	it("reports dangling links and unpaired linked tracks as plain cells", () => {
		const danglingMap = new Map_();
		place(danglingMap, 1, 2, "straight", "STRAIGHTH");
		const danglingReport = checkReport(danglingMap, createEmptyTimetable(0));

		expect(danglingReport.connectivity.connected).toBe(false);
		expect(danglingReport.connectivity.counts.dangling).toBe(1);
		expect(danglingReport.connectivity.dangling).toEqual({
			total: 1,
			items: [{ cell: { gx: 1, gy: 2 }, links: [3, 5] }],
			truncated: false,
		});

		const unpairedMap = linkedLine({ paired: false });
		const unpairedReport = checkReport(unpairedMap, createEmptyTimetable(0));

		expect(unpairedReport.connectivity.connected).toBe(false);
		expect(unpairedReport.connectivity.counts.unpairedLinked).toBe(2);
		expect(unpairedReport.connectivity.unpairedLinked.items).toHaveLength(2);
	});

	it("reports unnamed platforms, named locations, concourses, bridges, undirected tracks, and broken routes", () => {
		const map = line("X-P-X");
		map.addNamedLocation(new NamedLocation(2 * CELL, 1 * CELL));
		map.addConcourse(new Concourse(3 * CELL, 1 * CELL));
		// why: join the underpass between exits so the map stays connected while leaving the underpass unnamed.
		place(map, 3, 2, "exit", "EXITLEFT");
		place(map, 4, 2, "bridgeUnderpass", "UNDERPASS1");
		place(map, 5, 2, "exit", "EXITRIGHT");
		for (let gx = 3; gx <= 5; gx++) {
			map.getTrackAt(gx * CELL, 2 * CELL)?.addPreferredDirection(3, 5);
		}
		const straight = map.getTrackAt(1 * CELL, 0);
		straight?.clearPreferredDirections();
		const platform = map.getTrackAt(2 * CELL, 0);
		const east = map.getTrackAt(3 * CELL, 0);
		// why: leaving only eastbound on platform facing a westbound-only neighbour produces a no-continuation broken route.
		platform?.removePreferredDirection(5, 3);
		east?.removePreferredDirection(3, 5);

		const report = checkReport(map, createEmptyTimetable(0));
		expect(report.connectivity.connected).toBe(true);
		expect(report.connectivity.complete).toBe(false);
		expect(report.connectivity.counts.unnamed).toBe(4);
		expect(report.connectivity.unnamed.items).toEqual([
			{ cell: { gx: 2, gy: 1 }, kind: "namedLocation" },
			{ cell: { gx: 3, gy: 1 }, kind: "concourse" },
			{ cell: { gx: 2, gy: 0 }, kind: "platform" },
			{ cell: { gx: 4, gy: 2 }, kind: "bridgeUnderpass" },
		]);
		expect(report.connectivity.counts.undirected).toBe(1);
		expect(report.connectivity.undirected.items).toEqual([{ gx: 1, gy: 0 }]);
		expect(report.connectivity.counts.brokenRoutes).toBe(2);
		expect(report.connectivity.brokenRoutes.items).toEqual([
			{
				cell: { gx: 2, gy: 0 },
				entry: 3,
				exit: 5,
				reason: "no-continuation",
			},
			{
				cell: { gx: 3, gy: 0 },
				entry: 5,
				exit: 3,
				reason: "no-continuation",
			},
		]);
	});

	it("skips analysis when timetable has validation errors, using singular/plural and combined reasons", () => {
		const map = line("X-P-X", { 2: "Alpha" });
		const oneError = makeTimetable([
			makeService("1A01", [
				{
					kind: "startNew",
					time: t("06:00"),
					rear: { gx: 0, gy: 0 },
					front: { gx: 1, gy: 0 },
				},
				{ kind: "stop", location: "Missing", arrive: t("06:05") },
				{ kind: "finishExit", time: t("06:10"), exits: [{ gx: 4, gy: 0 }] },
			]),
		]);
		const reportOne = checkReport(map, oneError);
		expect(reportOne.ok).toBe(false);
		expect(reportOne.readyToOperate).toBe(false);
		expect(reportOne.validation.errorCount).toBe(1);
		expect(reportOne.analysis).toBeNull();
		expect(reportOne.analysisSkippedReason).toBe(
			"Skipped because the timetable has 1 validation error.",
		);

		const twoErrors = makeTimetable([
			makeService("1A01", [
				{
					kind: "startNew",
					time: t("06:00"),
					rear: { gx: 0, gy: 0 },
					front: { gx: 1, gy: 0 },
				},
				{ kind: "stop", location: "MissingA", arrive: t("06:05") },
				{ kind: "stop", location: "MissingB", arrive: t("06:06") },
				{ kind: "finishExit", time: t("06:10"), exits: [{ gx: 4, gy: 0 }] },
			]),
		]);
		const reportTwo = checkReport(map, twoErrors);
		expect(reportTwo.validation.errorCount).toBe(2);
		expect(reportTwo.analysisSkippedReason).toBe(
			"Skipped because the timetable has 2 validation errors.",
		);

		const combined = checkReport(new Map_(), oneError);
		expect(combined.analysisSkippedReason).toMatch(
			/the railway is not connected and the timetable has \d+ validation errors/,
		);
	});

	it("runs analysis on connected-but-incomplete maps with warnings only", () => {
		const map = line("X-P-X");
		nameCells(map, [2], "Alpha");
		map.getTrackAt(1 * CELL, 0)?.clearPreferredDirections();

		const timetable = makeTimetable([
			makeService("1A01", [
				{
					kind: "startNew",
					time: t("06:00"),
					rear: { gx: 0, gy: 0 },
					front: { gx: 1, gy: 0 },
				},
				{
					kind: "stop",
					location: "Alpha",
					arrive: t("06:02"),
					depart: t("06:03"),
				},
				{ kind: "finishExit", time: t("06:05"), exits: [{ gx: 4, gy: 0 }] },
			]),
		]);

		const report = checkReport(map, timetable);
		expect(report.connectivity.connected).toBe(true);
		expect(report.connectivity.complete).toBe(false);
		expect(report.validation.errorCount).toBe(0);
		expect(report.validation.warningCount).toBe(1);
		expect(report.validation.byCode["railway-incomplete"]).toBe(1);
		expect(report.ok).toBe(false);
		expect(report.readyToOperate).toBe(false);
		expect(report.analysis).not.toBeNull();
		expect(report.analysisSkippedReason).toBeNull();
	});

	it("marks an empty timetable on a complete map as ok but not readyToOperate", () => {
		const map = line("X-P-X", { 2: "Alpha" });
		const report = checkReport(map, createEmptyTimetable(t("06:00")));

		expect(report.ok).toBe(true);
		expect(report.readyToOperate).toBe(false);
		expect(report.validation.errorCount).toBe(0);
		expect(report.validation.warningCount).toBe(1);
		expect(report.analysis).not.toBeNull();
		expect(report.analysis?.arrivalsWithinMinutes).toBe(
			DEFAULT_CLASH_RANGES.arrivals,
		);
		expect(report.analysis?.departuresWithinMinutes).toBe(
			DEFAULT_CLASH_RANGES.departures,
		);
	});

	it("prioritizes errors before warnings when capping validation issues", () => {
		const map = line("X-P-X", { 2: "Alpha" });
		map.getTrackAt(1 * CELL, 0)?.clearPreferredDirections();
		const followOn = makeService(
			"1A02",
			[
				{ kind: "startNewService", time: t("06:10"), fromRef: "1A01" },
				{ kind: "finishExit", time: t("06:15"), exits: [{ gx: 4, gy: 0 }] },
			],
			TRAIN,
		);
		const invalid = makeService("1A01", [
			{
				kind: "startNew",
				time: t("06:00"),
				rear: { gx: 0, gy: 0 },
				front: { gx: 1, gy: 0 },
			},
			{ kind: "stop", location: "Nowhere", arrive: t("06:02") },
			{ kind: "finishNewService", time: t("06:10"), nextRef: "1A02" },
		]);

		const report = checkReport(map, makeTimetable([followOn, invalid]), {
			maxItems: 1,
		});
		expect(report.validation.errorCount).toBe(1);
		expect(report.validation.warningCount).toBe(2);
		expect(report.validation.issues.total).toBe(3);
		expect(report.validation.issues.truncated).toBe(true);
		expect(report.validation.issues.items).toHaveLength(1);
		expect(report.validation.issues.items[0]?.severity).toBe("error");
		expect(report.validation.issues.items[0]?.code).toBe("unknown-location");
	});

	it("sorts overfull occupancy and full clashes first, reports directions, and respects clashRanges and maxItems", () => {
		const map = doubleStationMap();
		const alphaServices = [0, 1].map((gy, idx) =>
			makeService(`1A0${idx + 1}`, [
				{
					kind: "startNew",
					time: t("06:00"),
					rear: { gx: 0, gy },
					front: { gx: 1, gy },
				},
				{
					kind: "stop",
					location: "Alpha",
					arrive: t("06:05"),
					depart: t("06:07"),
				},
				{ kind: "finishExit", time: t("06:12"), exits: [{ gx: 4, gy }] },
			]),
		);
		// why: Beta has 1 platform and 2 trains at the same minute, producing overfull occupancy and full clashes.
		const betaServices = [1, 2].map((idx) =>
			makeService(`1B0${idx}`, [
				{
					kind: "startNew",
					time: t(`06:0${(idx - 1) * 4}`),
					rear: { gx: 0, gy: 2 },
					front: { gx: 1, gy: 2 },
				},
				{
					kind: "stop",
					location: "Beta",
					arrive: t("06:05"),
					depart: t("06:07"),
				},
				{
					kind: "finishExit",
					time: t(`06:${12 + idx * 5}`),
					exits: [{ gx: 4, gy: 2 }],
				},
			]),
		);
		// why: Alpha has 2 platforms and trains enter from different exits (gy=0 vs gy=1), so Alpha clashes are not full while Beta clashes are full.
		const bufferMap = line("[-P-]", { 2: "Gamma" });
		const facingService = makeService("1C01", [
			{
				kind: "startNew",
				time: t("06:20"),
				rear: { gx: 2, gy: 0 },
				front: { gx: 3, gy: 0 },
			},
			{ kind: "finishRemainHere" },
		]);

		const timetable = makeTimetable([...alphaServices, ...betaServices]);
		const report = checkReport(map, timetable, {
			clashRanges: { arrivals: 2, departures: 3 },
		});

		expect(report.ok).toBe(true);
		expect(report.readyToOperate).toBe(true);
		expect(report.analysis).not.toBeNull();
		expect(report.analysis?.arrivalsWithinMinutes).toBe(2);
		expect(report.analysis?.departuresWithinMinutes).toBe(3);
		expect(report.analysis?.counts.occupancy).toBeGreaterThanOrEqual(2);
		expect(report.analysis?.counts.overfull).toBeGreaterThanOrEqual(1);
		expect(report.analysis?.occupancy.items[0]?.location).toBe("Beta");
		expect(report.analysis?.occupancy.items[0]?.overfull).toBe(true);
		expect(report.analysis?.counts.arrivalClashes).toBeGreaterThanOrEqual(2);
		expect(report.analysis?.counts.fullArrivalClashes).toBeGreaterThanOrEqual(
			1,
		);
		expect(report.analysis?.arrivalClashes.items[0]?.location).toBe("Beta");
		expect(report.analysis?.arrivalClashes.items[0]?.full).toBe(true);
		expect(report.analysis?.counts.departureClashes).toBeGreaterThanOrEqual(2);
		expect(report.analysis?.counts.fullDepartureClashes).toBeGreaterThanOrEqual(
			1,
		);
		expect(report.analysis?.departureClashes.items[0]?.location).toBe("Beta");
		expect(report.analysis?.departureClashes.items[0]?.full).toBe(true);

		const capped = checkReport(map, timetable, { maxItems: 1 });
		expect(capped.analysis?.occupancy.items).toHaveLength(1);
		expect(capped.analysis?.occupancy.truncated).toBe(true);
		expect(capped.analysis?.arrivalClashes.items).toHaveLength(1);
		expect(capped.analysis?.arrivalClashes.truncated).toBe(true);
		expect(capped.analysis?.departureClashes.items).toHaveLength(1);
		expect(capped.analysis?.departureClashes.truncated).toBe(true);

		const dirReport = checkReport(bufferMap, makeTimetable([facingService]));
		expect(dirReport.analysis?.counts.directions).toBe(1);
		expect(dirReport.analysis?.directions.items[0]?.check).toBe(
			"startsFacingBuffers",
		);
	});

	it("clamps maxItems to a non-negative integer or falls back to the default limit", () => {
		const map = line("X-P-X", { 2: "Alpha" });
		const tt = makeTimetable([
			makeService("1A01", [
				{
					kind: "startNew",
					time: t("06:00"),
					rear: { gx: 0, gy: 0 },
					front: { gx: 1, gy: 0 },
				},
				{ kind: "stop", location: "Nope1", arrive: t("06:01") },
				{ kind: "stop", location: "Nope2", arrive: t("06:02") },
				{ kind: "finishExit", time: t("06:05"), exits: [{ gx: 4, gy: 0 }] },
			]),
		]);

		expect(
			checkReport(map, tt, { maxItems: 0 }).validation.issues.items,
		).toHaveLength(0);
		expect(
			checkReport(map, tt, { maxItems: -5 }).validation.issues.items,
		).toHaveLength(0);
		expect(
			checkReport(map, tt, { maxItems: 1.9 }).validation.issues.items,
		).toHaveLength(1);
		expect(
			checkReport(map, tt, { maxItems: Number.NaN }).validation.issues.items,
		).toHaveLength(2);
		expect(
			checkReport(map, tt, { maxItems: Number.POSITIVE_INFINITY }).validation
				.issues.items,
		).toHaveLength(2);
		expect(DEFAULT_CHECK_REPORT_LIMIT).toBe(25);
	});

	it("produces a bounded, JSON-serializable report on Lea Valley", () => {
		const { map } = convertRailosRailway(railwayFile);
		const { timetable } = convertRailosTimetable(timetableFile, {
			title: "Lea Valley",
		});

		const report = checkReport(map, timetable);
		const json = JSON.stringify(report);
		expect(JSON.parse(json)).toEqual(report);
		expect(json.length).toBeLessThan(100_000);

		const lists = [
			report.connectivity.dangling,
			report.connectivity.unpairedLinked,
			report.connectivity.unnamed,
			report.connectivity.undirected,
			report.connectivity.brokenRoutes,
			report.validation.issues,
		];
		for (const list of lists) {
			expect(list.items.length).toBeLessThanOrEqual(DEFAULT_CHECK_REPORT_LIMIT);
		}
		if (report.analysis) {
			for (const list of [
				report.analysis.occupancy,
				report.analysis.arrivalClashes,
				report.analysis.departureClashes,
				report.analysis.directions,
			]) {
				expect(list.items.length).toBeLessThanOrEqual(
					DEFAULT_CHECK_REPORT_LIMIT,
				);
			}
		}
	});
});
