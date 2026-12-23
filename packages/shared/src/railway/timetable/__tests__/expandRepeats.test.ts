import { describe, expect, it } from "vitest";
import {
	cell,
	engineFor,
	line,
	nameCells,
	service,
	t,
	timetable,
} from "../../../sim/__tests__/fixtures";
import type { Patch } from "../../../util/patch";
import { defined } from "../../__tests__/test-helpers";
import { expandRepeats, repeatGroup } from "../expandRepeats";
import type { Action, Service, Timetable } from "../types";
import { validateTimetableStructure } from "../validate";

const repeat = { intervalMinutes: 20, headcodeIncrement: 2, count: 3 };
const takesOver: Patch<Service> = { train: undefined, repeat };

const start = (time: string, rear: number, front: number): Action => ({
	kind: "startNew",
	time: t(time),
	rear: cell(rear),
	front: cell(front),
});
const reverse = (time: string): Action => ({
	kind: "changeDirection",
	time: t(time),
});
const leave = (time: string, at = 0): Action => ({
	kind: "finishExit",
	time: t(time),
	exits: [cell(at)],
});

function through() {
	const map = line("X-P-P-X");
	nameCells(map, [2], "Ashfield");
	nameCells(map, [4], "Barton");
	return map;
}

function bay() {
	const map = line("XPPPP]");
	nameCells(map, [1, 2, 3, 4], "Bay");
	return map;
}

/** Ashfield at 1 and 2, Barton at 5 and 6, buffers at each end. */
function branch() {
	const map = line("[PP--PP]");
	nameCells(map, [1, 2], "Ashfield");
	nameCells(map, [5, 6], "Barton");
	return map;
}

const plain = () => [
	service(
		"1A00",
		[
			start("06:00", 0, 1),
			{
				kind: "stop",
				location: "Ashfield",
				arrive: t("06:01"),
				depart: t("06:02"),
				minDwellSeconds: 40,
			},
			{ kind: "pass", time: t("06:03"), location: "Barton", warning: true },
			leave("06:05", 6),
		],
		{ description: "Ashfield to Barton", repeat },
	),
];

const split = (kind: "frontSplit" | "rearSplit") => {
	const portionLeadsOut = kind === "rearSplit";
	return [
		service(
			"1A00",
			[
				start("06:00", 1, 2),
				{
					kind,
					time: t("06:01"),
					newRef: "2B01",
					massPercent: 30,
					powerPercent: 40,
					warning: true,
				},
				reverse(portionLeadsOut ? "06:06" : "06:03"),
				leave("06:08"),
			],
			{ repeat },
		),
		service(
			"2B01",
			[
				{ kind: "startFromSplit", time: t("06:01"), fromRef: "1A00" },
				reverse(portionLeadsOut ? "06:03" : "06:06"),
				leave("06:08"),
			],
			takesOver,
		),
	];
};

const join = () => [
	service(
		"1A00",
		[
			start("06:00", 1, 2),
			{ kind: "joinedBy", time: t("06:01"), otherRef: "2B01" },
			reverse("06:03"),
			leave("06:05"),
		],
		{ repeat },
	),
	service(
		"2B01",
		[
			start("06:00", 3, 4),
			{ kind: "finishJoin", time: t("06:01"), otherRef: "1A00" },
		],
		{ repeat },
	),
];

const chain = () => [
	service(
		"2B01",
		[
			{ kind: "startNewService", time: t("06:04"), fromRef: "1A00" },
			reverse("06:04"),
			{ kind: "finishNewService", time: t("06:05"), nextRef: "5C00" },
		],
		takesOver,
	),
	service(
		"1A00",
		[
			start("06:00", 0, 1),
			{ kind: "stop", location: "Bay", arrive: t("06:01") },
			{ kind: "finishNewService", time: t("06:04"), nextRef: "2B01" },
		],
		{ repeat },
	),
	service(
		"5C00",
		[
			{ kind: "startNewService", time: t("06:05"), fromRef: "2B01" },
			{ kind: "changeDescription", time: t("06:05"), description: "Empty" },
			leave("06:07"),
		],
		takesOver,
	),
];

const outward = (first: Action, extra: Patch<Service>) =>
	service(
		"1A00",
		[
			first,
			{ kind: "stop", location: "Ashfield", depart: t("06:02") },
			{ kind: "stop", location: "Barton", arrive: t("06:04") },
			{ kind: "finishNewService", time: t("06:06"), nextRef: "1A01" },
		],
		{ repeat, ...extra },
	);
const inward = (last: Action) =>
	service(
		"1A01",
		[
			{ kind: "startNewService", time: t("06:06"), fromRef: "1A00" },
			reverse("06:07"),
			{ kind: "stop", location: "Barton", depart: t("06:08") },
			{ kind: "stop", location: "Ashfield", arrive: t("06:10") },
			reverse("06:15"),
			last,
		],
		takesOver,
	);
const created: Action = {
	kind: "startNewShuttle",
	time: t("06:00"),
	rear: cell(1),
	front: cell(2),
	otherRef: "1A01",
};
const fed: Action = {
	kind: "startShuttle",
	time: t("06:00"),
	fromRef: "5X00",
	otherRef: "1A01",
};
const staysHere: Action = {
	kind: "finishShuttleRemainHere",
	time: t("06:20"),
	otherRef: "1A00",
};
const handsOver: Action = {
	kind: "finishShuttleNewService",
	time: t("06:20"),
	otherRef: "1A00",
	nextRef: "5Y00",
};
const feeder = () =>
	service("5X00", [
		{ ...start("05:55", 1, 2) },
		{ kind: "finishToShuttle", time: t("06:00"), nextRef: "1A00" },
	]);
const finisher = () =>
	service(
		"5Y00",
		[
			{ kind: "startFromShuttle", time: t("07:20"), fromRef: "1A01" },
			{ kind: "stop", location: "Ashfield", depart: t("07:22") },
			{ kind: "stop", location: "Barton", arrive: t("07:24") },
			{ kind: "finishRemainHere" },
		],
		{ train: undefined },
	);

function logOf(map: ReturnType<typeof line>, tt: Timetable) {
	const engine = engineFor(map, tt);
	engine.handle({ type: "run" });
	engine.advance(3 * 3600);
	return engine.drainLog();
}

const early = (services: Service[]) => timetable(services, t("05:30"));
const refsOf = (tt: Timetable) => tt.services.map((s) => s.ref);
const find = (tt: Timetable, ref: string) =>
	defined(
		tt.services.find((s) => s.ref === ref),
		ref,
	);

describe("an expanded timetable plays the same", () => {
	it.each([
		["plain repeats", through, plain, 4],
		["a front split", bay, () => split("frontSplit"), 8],
		["a rear split", bay, () => split("rearSplit"), 8],
		["a join", bay, join, 8],
		["a chain of next services", bay, chain, 12],
		[
			"a shuttle that hands over at the end",
			branch,
			() => [inward(handsOver), finisher(), outward(created, {})],
			9,
		],
		[
			"a shuttle with a feeder and a finishing service",
			branch,
			() => [
				feeder(),
				outward(fed, { train: undefined }),
				inward(handsOver),
				finisher(),
			],
			10,
		],
	])("%s", (_, map, services, count) => {
		const before = early(services());
		expect(validateTimetableStructure(before)).toEqual([]);
		const after = expandRepeats(before, "1A00");
		expect(after.services).toHaveLength(count);
		expect(after.services.some((s) => s.repeat)).toBe(false);
		expect(validateTimetableStructure(after)).toEqual([]);

		const log = logOf(map(), before);
		expect(log.length).toBeGreaterThan(8);
		expect(log.filter((l) => /waiting|failed|ERROR/.test(l.text))).toEqual([]);
		expect(logOf(map(), after)).toEqual(log);
	});

	it("a shuttle that stays at the end, but for the time it terminates", () => {
		const before = early([outward(created, {}), inward(staysHere)]);
		const after = expandRepeats(before, "1A01");
		expect(validateTimetableStructure(after)).toEqual([]);

		const log = logOf(branch(), before);
		const expanded = logOf(branch(), after);
		// An ordinary finish of this kind has no time, so the train does not wait for 07:20.
		expect(log.at(-1)?.text).toBe("07:20:00: 1A07 terminated at Ashfield");
		expect(expanded.at(-1)?.text).toBe("07:15:00: 1A07 terminated at Ashfield");
		expect(expanded.slice(0, -1)).toEqual(log.slice(0, -1));
	});
});

describe("expanding repeats", () => {
	it("puts each run where its service stood, with its own reference, times and links", () => {
		const other = service("9Z99", [
			start("09:00", 1, 2),
			{ kind: "finishRemainHere" },
		]);
		const [second, first, third] = chain();
		const before = early([
			defined(second, "2B01"),
			other,
			defined(first, "1A00"),
			defined(third, "5C00"),
		]);
		const after = expandRepeats(before, "5C00");
		expect(refsOf(after)).toEqual([
			...["2B01", "2B03", "2B05", "2B07"],
			"9Z99",
			...["1A00", "1A02", "1A04", "1A06"],
			...["5C00", "5C02", "5C04", "5C06"],
		]);
		expect(after.services[4]).toBe(other);
		expect(find(after, "2B05")).toEqual({
			ref: "2B05",
			actions: [
				{ kind: "startNewService", time: t("06:44"), fromRef: "1A04" },
				reverse("06:44"),
				{ kind: "finishNewService", time: t("06:45"), nextRef: "5C04" },
			],
		});
	});

	it("keeps each heading above the services it was above", () => {
		const before = {
			...early([...plain(), service("9Z99", [])]),
			comments: [
				{ text: "First", above: 0 },
				{ text: "Second", above: plain().length },
			],
		};
		const after = expandRepeats(before, defined(plain()[0]).ref);
		expect(after.comments).toEqual([
			{ text: "First", above: 0 },
			{ text: "Second", above: after.services.length - 1 },
		]);
		expect(after.services.at(-1)?.ref).toBe("9Z99");
	});

	it("keeps the description and dwell, and the train only where one is created", () => {
		const after = expandRepeats(early(plain()), "1A00");
		const [original] = plain();
		expect(find(after, "1A06")).toMatchObject({
			description: "Ashfield to Barton",
			train: original?.train,
			actions: [
				{ kind: "startNew" },
				{ minDwellSeconds: 40, arrive: t("07:01"), depart: t("07:02") },
				{ kind: "pass", warning: true },
				{ kind: "finishExit" },
			],
		});

		const shuttle = expandRepeats(
			early([outward(created, {}), inward(staysHere)]),
			"1A00",
		);
		expect(find(shuttle, "1A00").train).toBeDefined();
		expect(find(shuttle, "1A02").train).toBeUndefined();
	});

	it("turns every shuttle link into an ordinary one", () => {
		const after = expandRepeats(
			early([
				feeder(),
				outward(fed, { train: undefined }),
				inward(handsOver),
				finisher(),
			]),
			"1A01",
		);
		const ends = (ref: string) => {
			const { actions } = find(after, ref);
			return [actions[0], actions.at(-1)];
		};
		expect(ends("5X00")[1]).toEqual({
			kind: "finishNewService",
			time: t("06:00"),
			nextRef: "1A00",
		});
		expect(ends("1A00")[0]).toMatchObject({
			kind: "startNewService",
			fromRef: "5X00",
		});
		expect(ends("1A02")[0]).toMatchObject({
			kind: "startNewService",
			fromRef: "1A01",
		});
		expect(ends("1A01")[1]).toMatchObject({
			kind: "finishNewService",
			nextRef: "1A02",
		});
		expect(ends("1A07")[1]).toMatchObject({
			kind: "finishNewService",
			nextRef: "5Y00",
		});
		expect(ends("5Y00")[0]).toEqual({
			kind: "startNewService",
			time: t("07:20"),
			fromRef: "1A07",
		});
	});

	it("matches both ends of a shuttle whose times are a few seconds apart, and drops a warning on staying", () => {
		const before = early([
			outward(created, {}),
			inward({ ...staysHere, time: t("06:20:08"), warning: true }),
		]);
		expect(validateTimetableStructure(before)).toEqual([]);
		const after = expandRepeats(before, "1A00");
		expect(validateTimetableStructure(after)).toEqual([]);
		expect(find(after, "1A07").actions.at(-1)).toEqual({
			kind: "finishRemainHere",
		});
	});

	it("expands a shuttle that alternates with itself", () => {
		const before = early([
			service(
				"1A00",
				[
					{ ...created, otherRef: "1A00" },
					{ ...staysHere, otherRef: "1A00" },
				],
				{ repeat },
			),
		]);
		const after = expandRepeats(before, "1A00");
		expect(refsOf(after)).toEqual(["1A00", "1A02", "1A04", "1A06"]);
		expect(validateTimetableStructure(after)).toEqual([]);
	});

	it.each([
		["an increase of 0", "1A05", 0, ["1A05", "2-1A05", "3-1A05", "4-1A05"]],
		["a wrap past 99", "1A98", 1, ["1A98", "1A99", "1A00", "2-1A01"]],
		["a prefix", "LV1A05", 2, ["LV1A05", "LV1A07", "LV1A09", "LV1A11"]],
	])("gives free references after %s", (_, ref, headcodeIncrement, refs) => {
		const [original] = plain();
		const taken = service("1A01", [
			start("09:00", 0, 1),
			{ kind: "finishRemainHere" },
		]);
		const before = early([
			applyRef(defined(original, "service"), ref, headcodeIncrement),
			taken,
		]);
		const after = expandRepeats(before, ref);
		expect(refsOf(after)).toEqual([...refs, "1A01"]);
		expect(validateTimetableStructure(after)).toEqual([]);
		expect(logOf(through(), after)).toEqual(logOf(through(), before));
	});

	it("leaves the timetable alone when the service does not repeat, or a linked one repeats differently", () => {
		const once = early([feeder()]);
		expect(repeatGroup(once, "5X00")).toBeNull();
		expect(expandRepeats(once, "5X00")).toBe(once);

		const [whole, coupled] = join();
		const uneven = early([
			defined(whole, "1A00"),
			{ ...defined(coupled, "2B01"), repeat: { ...repeat, count: 2 } },
		]);
		expect(repeatGroup(uneven, "1A00")?.mismatch?.ref).toBe("2B01");
		expect(expandRepeats(uneven, "1A00")).toBe(uneven);
	});

	it("counts the services it will make, without the feeder and finishing service", () => {
		const tt = early([
			feeder(),
			outward(fed, { train: undefined }),
			inward(handsOver),
			finisher(),
		]);
		expect(repeatGroup(tt, "1A00")).toMatchObject({ total: 8 });
		expect(repeatGroup(tt, "1A00")?.services.map((s) => s.ref)).toEqual([
			"1A00",
			"1A01",
		]);
	});

	it("keeps every headcode with thousands of runs and no increase", () => {
		const many = { intervalMinutes: 1, headcodeIncrement: 0, count: 4999 };
		const before = early(chain().map((s) => ({ ...s, repeat: many })));
		const after = expandRepeats(before, "1A00");
		expect(new Set(refsOf(after)).size).toBe(15_000);
		expect(refsOf(after).every((ref) => ref.length <= 8)).toBe(true);
		expect(new Set(refsOf(after).map((ref) => ref.slice(-4))).size).toBe(3);
		expect(validateTimetableStructure(after)).toEqual([]);
	});
});

function applyRef(
	original: Service,
	ref: string,
	headcodeIncrement: number,
): Service {
	return { ...original, ref, repeat: { ...repeat, headcodeIncrement } };
}
