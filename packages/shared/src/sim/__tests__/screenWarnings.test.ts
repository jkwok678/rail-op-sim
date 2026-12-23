import { describe, expect, it } from "vitest";
import type { Action } from "../../railway/timetable/types";
import { emptyCounters } from "../engine";
import { PerformanceLog } from "../log";
import type { LogLine } from "../types";
import {
	cell,
	engineFor,
	line,
	nameCells,
	service,
	TRAIN,
	t,
	timetable,
} from "./fixtures";

const enter = (rear: number, front: number, extra = {}): Action => ({
	kind: "startNew",
	time: t("06:00"),
	rear: cell(rear),
	front: cell(front),
	...extra,
});

function bay() {
	const map = line("XPPPP]");
	nameCells(map, [1, 2, 3, 4], "Bay");
	return map;
}

function lines(
	map: ReturnType<typeof line>,
	services: Parameters<typeof timetable>[0],
	seconds: number,
) {
	const engine = engineFor(map, timetable(services));
	engine.handle({ type: "run" });
	engine.advance(seconds);
	return engine.drainLog();
}

const shown = (all: LogLine[]) => all.filter((l) => l.screen !== undefined);

describe("what RailOS sends to the warning lines", () => {
	it("shows a W action as the time and the text, with no WARNING", () => {
		const log = new PerformanceLog(emptyCounters());
		log.info(3600 * 6, "1A01 arrived at Bay", true);
		expect(log.lines).toEqual([
			{
				time: 21600,
				level: "warning",
				text: "06:00:00 WARNING: 1A01 arrived at Bay",
				screen: "06:00:00: 1A01 arrived at Bay",
			},
		]);
	});

	it("keeps every line RailOS only logs off the screen", () => {
		const log = new PerformanceLog(emptyCounters());
		log.info(0, "plain");
		log.timed(0, 0, "on time", "arrival");
		log.warning(0, "log only");
		log.error(0, "an error");
		expect(shown(log.lines)).toEqual([]);
	});

	it("shows a warning or error line that RailOS also sends", () => {
		const log = new PerformanceLog(emptyCounters());
		log.warningOnScreen(0, "held");
		log.errorOnScreen(0, "short");
		expect(log.lines.map((l) => [l.level, l.screen])).toEqual([
			["warning", "00:00:00: held"],
			["error", "00:00:00: short"],
		]);
	});

	it("shows a blocked start once, and not the lines beside it", () => {
		const all = lines(
			bay(),
			[
				service("1A01", [enter(1, 2), { kind: "finishRemainHere" }]),
				service("1B01", [enter(1, 2), { kind: "finishRemainHere" }]),
			],
			300,
		);
		expect(shown(all).map((l) => l.screen)).toEqual([
			"06:00:00: 1B01 is unable to start: its start position is occupied.",
		]);
	});

	it("shows a split that cannot happen", () => {
		const map = line("XPP");
		nameCells(map, [1, 2], "Short");
		const all = lines(
			map,
			[
				service("1A01", [
					enter(1, 2),
					{ kind: "frontSplit", time: t("06:00"), newRef: "2B01" },
					{ kind: "finishRemainHere" },
				]),
			],
			120,
		);
		expect(shown(all).map((l) => l.screen)).toEqual([
			"06:00:30: 1A01 failed to split - location too short at Short",
		]);
	});

	it("shows a train waiting to join", () => {
		const all = lines(
			bay(),
			[
				service("1B01", [
					enter(1, 2),
					{ kind: "finishJoin", time: t("06:00"), otherRef: "1A01" },
				]),
			],
			300,
		);
		expect(shown(all).map((l) => l.screen)).toEqual([
			"06:00:30: 1B01 waiting to join 1A01 at Bay",
		]);
	});

	it("shows a train that has no power to depart", () => {
		const map = line("X-PP---X");
		nameCells(map, [2, 3], "Ashfield");
		const all = lines(
			map,
			[
				service(
					"1A01",
					[
						enter(2, 3),
						{ kind: "stop", location: "Ashfield", depart: t("06:01") },
						{ kind: "finishExit", time: t("06:05"), exits: [cell(7)] },
					],
					{ train: { ...TRAIN, powerKw: 0 } },
				),
			],
			300,
		);
		expect(shown(all).map((l) => l.screen)).toEqual([
			"06:01:00: 1A01 can't depart because it has no power at Ashfield",
		]);
	});

	it("keeps a train that cannot be run off the screen", () => {
		const all = lines(
			bay(),
			[service("1A01", [{ kind: "finishRemainHere" }])],
			60,
		);
		expect(shown(all)).toEqual([]);
	});
});
