import { describe, expect, it } from "vitest";
import { reverseService } from "../reverseService";
import { parseSimTime } from "../time";
import type { Action, Service } from "../types";
import { validateTimetableStructure } from "../validate";

const at = parseSimTime;
const cell = { gx: 0, gy: 0 };
const train = {
	startSpeedKmh: 0,
	maxSpeedKmh: 120,
	massTonnes: 200,
	brakeForceTonnes: 100,
	powerKw: 2000,
};

const enter = (time: string): Action => ({
	kind: "startNew",
	time: at(time),
	rear: cell,
	front: { gx: 1, gy: 0 },
});
const leave = (time: string): Action => ({
	kind: "finishExit",
	time: at(time),
	exits: [cell],
});
const takeOver = (time: string): Action => ({
	kind: "startNewService",
	time: at(time),
	fromRef: "",
});
const handOver = (time: string): Action => ({
	kind: "finishNewService",
	time: at(time),
	nextRef: "",
});
const stop = (
	location: string,
	times: { arrive?: string; depart?: string },
): Action => ({
	kind: "stop",
	location,
	...(times.arrive !== undefined && { arrive: at(times.arrive) }),
	...(times.depart !== undefined && { depart: at(times.depart) }),
});
const service = (...actions: Action[]): Service => ({ ref: "1A01", actions });
const middle = ({ actions }: Service) => actions.slice(1, -1);

describe("reverseService", () => {
	it("mirrors every time from the last, swapping arrivals and departures", () => {
		const outward = service(
			enter("06:00"),
			stop("Ashfield", { depart: "06:02" }),
			{ kind: "pass", time: at("06:10"), location: "Junction" },
			stop("Barton", { arrive: "06:20", depart: "06:23" }),
			leave("06:30"),
		);
		expect(reverseService(outward).actions).toStrictEqual([
			takeOver("00:00"),
			stop("Barton", { arrive: "00:07", depart: "00:10" }),
			{ kind: "pass", time: at("00:20"), location: "Junction" },
			stop("Ashfield", { arrive: "00:28" }),
			handOver("00:30"),
		]);
	});

	it("keeps both halves of a stop around a change of direction, even when the second is stored as an arrival", () => {
		const outward = service(
			enter("06:00"),
			stop("Ashfield", { arrive: "06:10" }),
			{ kind: "changeDirection", time: at("06:12") },
			stop("Ashfield", { arrive: "06:15" }),
			leave("06:30"),
		);
		expect(middle(reverseService(outward))).toStrictEqual([
			stop("Ashfield", { arrive: "00:15" }),
			{ kind: "changeDirection", time: at("00:18") },
			stop("Ashfield", { depart: "00:20" }),
		]);
	});

	it.each([
		[{ arrive: "06:20" }, { depart: "00:00" }, "00:20"],
		[
			{ arrive: "06:20", depart: "06:25" },
			{ arrive: "00:00", depart: "00:05" },
			"00:25",
		],
	])(
		"mirrors from the last booked time when the train remains there",
		(last, first, finish) => {
			const outward = service(
				enter("06:00"),
				stop("Ashfield", { depart: "06:05" }),
				stop("Barton", last),
				{ kind: "finishRemainHere" },
			);
			const { actions } = reverseService(outward);
			expect(actions[0]).toEqual(takeOver("00:00"));
			expect(actions[1]).toStrictEqual(stop("Barton", first));
			expect(actions.at(-1)).toEqual(handOver(finish));
		},
	);

	it("keeps what each action does, but not its link, warning or minimum dwell", () => {
		const time = at("06:10");
		const outward = service(
			enter("06:00"),
			{
				kind: "stop",
				location: "Ashfield",
				arrive: time,
				depart: time,
				minDwellSeconds: 30,
				warning: true,
			},
			{ kind: "frontSplit", time, newRef: "2B01", massPercent: 30 },
			{ kind: "rearSplit", time, newRef: "2B02", powerPercent: 0 },
			{ kind: "joinedBy", time, otherRef: "2B03", warning: true },
			{ kind: "changeDescription", time, description: "Express" },
			{ kind: "changeMaxSpeed", time, maxSpeedKmh: 60 },
			leave("06:20"),
		);
		const mirrored = at("00:10");
		expect(middle(reverseService(outward))).toStrictEqual([
			{ kind: "changeMaxSpeed", time: mirrored, maxSpeedKmh: 60 },
			{ kind: "changeDescription", time: mirrored, description: "Express" },
			{ kind: "joinedBy", time: mirrored, otherRef: "" },
			{ kind: "rearSplit", time: mirrored, newRef: "", powerPercent: 0 },
			{ kind: "frontSplit", time: mirrored, newRef: "", massPercent: 30 },
			stop("Ashfield", { arrive: "00:10", depart: "00:10" }),
		]);
	});

	it("keeps the train and leaves out the description and repeat", () => {
		const outward: Service = {
			...service(enter("06:00"), leave("06:20")),
			train,
			description: "Ashfield to Barton",
			repeat: { intervalMinutes: 30, headcodeIncrement: 1, count: 2 },
		};
		expect(reverseService(outward)).toStrictEqual({
			ref: "1A01",
			train,
			actions: [takeOver("00:00"), handOver("00:20")],
		});
	});

	it("reports only the links left to fill in as errors", () => {
		const outward: Service = {
			...service(
				enter("06:00"),
				stop("Ashfield", { arrive: "06:05", depart: "06:07" }),
				leave("06:20"),
			),
			train,
		};
		const issues = validateTimetableStructure({
			version: 1,
			startTime: at("05:00"),
			services: [reverseService(outward)],
		});
		expect(issues.map((i) => [i.severity, i.code, i.actionIndex])).toEqual([
			["warning", "unused-train", undefined],
			["error", "unknown-service-ref", 2],
			["error", "unknown-service-ref", 0],
		]);
	});

	it("gives back every time and place between start and finish when reversed twice", () => {
		const outward = service(
			takeOver("00:00"),
			{ kind: "changeDirection", time: at("00:01") },
			stop("Ashfield", { depart: "00:02" }),
			{ kind: "pass", time: at("00:10"), location: "Junction" },
			stop("Barton", { arrive: "00:20" }),
			{ kind: "changeDirection", time: at("00:21") },
			stop("Barton", { depart: "00:23" }),
			stop("Carlow", { arrive: "00:30", depart: "00:31" }),
			stop("Denby", { arrive: "00:40" }),
			handOver("00:42"),
		);
		expect(reverseService(reverseService(outward))).toStrictEqual(outward);
	});
});
