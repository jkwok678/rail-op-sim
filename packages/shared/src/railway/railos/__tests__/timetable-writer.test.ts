import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { timetableArb } from "../../../testing/arbitraries";
import { entriesOf, withEntries } from "../../timetable/entries";
import type { Action, Service, Timetable } from "../../timetable/types";
import { convertRailosTimetable, writeRailosTimetable } from "..";
import { fuzzParams } from "./fuzz-config";

const at = (hours: number, minutes = 0, seconds = 0) =>
	hours * 3600 + minutes * 60 + seconds;

const TRAIN = {
	startSpeedKmh: 0,
	maxSpeedKmh: 120,
	massTonnes: 100,
	brakeForceTonnes: 60.5,
	powerKw: 1500,
};
const TAKE_OVER: Action = {
	kind: "startNewService",
	time: at(6),
	fromRef: "1A00",
};
const REMAIN: Action = { kind: "finishRemainHere" };

const service = (over: Partial<Service> = {}): Service => ({
	ref: "1A01",
	actions: [TAKE_OVER, REMAIN],
	...over,
});
const middle = (...actions: Action[]): Service =>
	service({ actions: [TAKE_OVER, ...actions, REMAIN] });
const write = (...services: Service[]) =>
	writeRailosTimetable({ startTime: at(6), services });

/** why: the entries between the start time and the end of the file. */
const entries = (text: string) => text.split("\0").slice(1, -1);

/** why: an absent flag and a false one mean the same, as do an absent share and the half it stands for, and a file keeps no such difference. Nor does it label a lone time. */
function meaning({ startTime, services }: Timetable): unknown {
	const plain = services.map(({ description, actions, ...rest }) => ({
		...rest,
		description: description || undefined,
		actions: actions.map((action) => ({
			...action,
			warning: action.warning === true,
			...(action.kind === "stop" &&
			(action.arrive === undefined || action.depart === undefined)
				? {
						arrive: undefined,
						depart: undefined,
						only: action.arrive ?? action.depart,
					}
				: {}),
			...(action.kind === "startNew"
				? { signallerControl: action.signallerControl === true }
				: {}),
			...(action.kind === "frontSplit" || action.kind === "rearSplit"
				? {
						massPercent: action.massPercent ?? 50,
						powerPercent: action.powerPercent ?? 50,
					}
				: {}),
		})),
	}));
	return JSON.parse(JSON.stringify({ startTime, services: plain }));
}

describe("writeRailosTimetable", () => {
	it("writes the start time, then NUL-ended services", () => {
		expect(write(service(), service({ ref: "1A02" }))).toEqual({
			text: "06:00\r\n\x001A01,06:00;Sns;1A00,Frh\x001A02,06:00;Sns;1A00,Frh\0",
			warnings: [],
		});
	});

	const pair = { rear: { gx: -3, gy: 0 }, front: { gx: 4, gy: 5 } };
	const time = at(6, 5);
	const starts: [string, Action][] = [
		["06:05;Snt;N3-0 4-N5", { kind: "startNew", time, ...pair }],
		[
			"06:05;Snt-sh;N3-0 4-N5;1B01",
			{ kind: "startNewShuttle", time, ...pair, otherRef: "1B01" },
		],
		["06:05;Sfs;1B01", { kind: "startFromSplit", time, fromRef: "1B01" }],
		["06:05;Sns;1B01", { kind: "startNewService", time, fromRef: "1B01" }],
		[
			"06:05;Sns-sh;1B02;1B01",
			{ kind: "startShuttle", time, fromRef: "1B01", otherRef: "1B02" },
		],
		["06:05;Sns-fsh;1B01", { kind: "startFromShuttle", time, fromRef: "1B01" }],
	];
	const middles: [string, Action][] = [
		["06:05;Halt", { kind: "stop", location: "Halt", depart: time }],
		[
			"06:05;06:07;Halt;45",
			{
				kind: "stop",
				location: "Halt",
				arrive: time,
				depart: at(6, 7),
				minDwellSeconds: 45,
			},
		],
		[
			"W06:05;pas;Halt",
			{ kind: "pass", time, location: "Halt", warning: true },
		],
		["06:05;cdt", { kind: "changeDirection", time }],
		["06:05;fsp;1B01", { kind: "frontSplit", time, newRef: "1B01" }],
		[
			"06:05;rsp;1B01;30-0",
			{
				kind: "rearSplit",
				time,
				newRef: "1B01",
				massPercent: 30,
				powerPercent: 0,
			},
		],
		[
			"06:05;rsp;1B01;30-50",
			{ kind: "rearSplit", time, newRef: "1B01", massPercent: 30 },
		],
		["06:05;jbo;1B01", { kind: "joinedBy", time, otherRef: "1B01" }],
		[
			"06:05;dsc;To Leeds",
			{ kind: "changeDescription", time, description: "To Leeds" },
		],
		["06:05;cms;90", { kind: "changeMaxSpeed", time, maxSpeedKmh: 90 }],
	];
	const finishes: [string, Action][] = [
		["06:05;Fns;1B01", { kind: "finishNewService", time, nextRef: "1B01" }],
		["06:05;Fjo;1B01", { kind: "finishJoin", time, otherRef: "1B01" }],
		["06:05;F-nshs;1B01", { kind: "finishToShuttle", time, nextRef: "1B01" }],
		["Frh", { kind: "finishRemainHere" }],
		[
			"W06:05;Fns;1B01",
			{ kind: "finishNewService", time, nextRef: "1B01", warning: true },
		],
		[
			"06:05;Fer;N3-0 4-N5",
			{ kind: "finishExit", time, exits: [pair.rear, pair.front] },
		],
		[
			"06:05;Frh-sh;1B01",
			{ kind: "finishShuttleRemainHere", time, otherRef: "1B01" },
		],
		[
			"06:05;Fns-sh;1B02;1B01",
			{
				kind: "finishShuttleNewService",
				time,
				nextRef: "1B01",
				otherRef: "1B02",
			},
		],
	];
	const cases = [
		...starts.map(([field, action]) => ({
			field,
			action,
			actions: [action, REMAIN],
		})),
		...middles.map(([field, action]) => ({
			field,
			action,
			actions: [TAKE_OVER, action, REMAIN],
		})),
		...finishes.map(([field, action]) => ({
			field,
			action,
			actions: [TAKE_OVER, action],
		})),
	];
	it.each(cases)("writes $field", ({ field, action, actions }) => {
		const creates =
			action.kind === "startNew" || action.kind === "startNewShuttle";
		const one = service({
			actions,
			...(creates ? { description: "Up", train: TRAIN } : {}),
		});
		const { text, warnings } = write(one);
		expect(warnings).toEqual([]);
		expect(text.split(/[,\0]/)).toContain(field);
		const { timetable } = convertRailosTimetable(text);
		expect(meaning(timetable)).toEqual(
			meaning({ version: 1, startTime: at(6), services: [one] }),
		);
	});

	it("writes a train's figures and its repeats", () => {
		const { text, warnings } = write(
			service({
				description: "Up",
				train: { ...TRAIN, signallerSpeedKmh: 30 },
				actions: [{ kind: "startNew", time, ...pair }, REMAIN],
				repeat: { intervalMinutes: 30, headcodeIncrement: 2, count: 4 },
			}),
		);
		expect(warnings).toEqual([]);
		expect(entries(text)).toEqual([
			"1A01;Up;0;120;100;60.5;1500;30,06:05;Snt;N3-0 4-N5,Frh,R;30;2;4",
		]);
	});

	it("writes a start under signaller control alone, as RailOS needs", () => {
		const start: Action = {
			kind: "startNew",
			time,
			...pair,
			signallerControl: true,
			warning: true,
		};
		const { text, warnings } = write(
			service({ description: "Up", train: TRAIN, actions: [start, REMAIN] }),
		);
		expect(entries(text)).toEqual([
			"1A01;Up;0;120;100;60.5;1500,06:05;Snt;N3-0 4-N5;S",
		]);
		expect(warnings).toEqual([
			expect.stringContaining("everything after its start was left out"),
			expect.stringContaining("the warning on its start was left out"),
		]);
	});

	it.each<[string, Service, string, RegExp]>([
		[
			"seconds",
			middle({ kind: "changeDirection", time: at(6, 5, 59) }),
			"06:05;cdt",
			/^Service "1A01": 1 time lost the seconds/,
		],
		[
			"a comma in a location",
			middle({ kind: "pass", time, location: "Hull, Paragon" }),
			"06:05;pas;Hull Paragon",
			/"Hull, Paragon" was written as "Hull Paragon"/,
		],
		[
			"a NUL and letters outside the character set",
			middle({ kind: "changeDescription", time, description: "a\0b\u6771" }),
			"06:05;dsc;a b?",
			/was written as "a b\?"/,
		],
		[
			"a long description",
			middle({
				kind: "changeDescription",
				time,
				description: "x".repeat(61),
			}),
			`06:05;dsc;${"x".repeat(60)}`,
			/new description/,
		],
		[
			"a short dwell",
			middle({
				kind: "stop",
				location: "Halt",
				depart: time,
				minDwellSeconds: 10,
			}),
			"06:05;Halt;30",
			/minimum dwell 10 was written as 30/,
		],
		[
			"a fractional speed",
			middle({ kind: "changeMaxSpeed", time, maxSpeedKmh: 90.4 }),
			"06:05;cms;90",
			/new maximum speed 90.4 was rounded/,
		],
		[
			"a lone arrival at the first location",
			middle({ kind: "stop", location: "Halt", arrive: time }),
			"06:05;Halt",
			/booked as its arrival, but RailOS will read it as its departure/,
		],
		[
			"a repeated exit",
			service({
				actions: [
					TAKE_OVER,
					{ kind: "finishExit", time, exits: [pair.rear, pair.rear] },
				],
			}),
			"06:05;Fer;N3-0",
			/an exit listed twice/,
		],
		[
			"a warning on staying put",
			service({
				actions: [TAKE_OVER, { kind: "finishRemainHere", warning: true }],
			}),
			"Frh",
			/the warning on its finish was left out/,
		],
		[
			"a warning on joining another train",
			service({
				actions: [
					TAKE_OVER,
					{ kind: "finishJoin", time, otherRef: "1B01", warning: true },
				],
			}),
			"06:05;Fjo;1B01",
			/the warning on its finish was left out/,
		],
		[
			"a dwell on a departure",
			middle({
				kind: "stop",
				location: "Halt",
				depart: time,
				minDwellSeconds: 31,
			}),
			"06:05;Halt",
			/minimum dwell 31 at "Halt" was left out/,
		],
		[
			"repeats whose last departure is past 95:59",
			service({
				actions: [
					TAKE_OVER,
					{ kind: "stop", location: "Halt", arrive: at(94), depart: at(95) },
					REMAIN,
				],
				repeat: { intervalMinutes: 60, headcodeIncrement: 2, count: 1 },
			}),
			"94:00;95:00;Halt",
			/its repeats were left out/,
		],
	])("changes %s and says so", (_what, one, field, warning) => {
		const { text, warnings } = write(one);
		expect(text.split(/[,\0]/)).toContain(field);
		expect(warnings).toEqual([expect.stringMatching(warning)]);
	});

	it("warns when a lone departure follows an earlier location", () => {
		const { warnings } = write(
			middle(
				{ kind: "stop", location: "Halt", depart: time },
				{ kind: "stop", location: "Mill", depart: time },
			),
		);
		expect(warnings).toEqual([
			expect.stringMatching(/"Mill".*RailOS will read it as its arrival/),
		]);
	});

	const halt = { kind: "stop", location: "Halt" } as const;
	const entering = (startSpeedKmh: number, ...actions: Action[]) =>
		service({
			description: "Up",
			train: { ...TRAIN, startSpeedKmh },
			actions: [{ kind: "startNew", time: at(6), ...pair }, ...actions],
		});
	const reverse: Action = { kind: "changeDirection", time };
	const mill: Action = { kind: "stop", location: "Mill", arrive: at(6, 9) };
	it.each<[string, Service]>([
		[
			"leaving after reversing",
			middle(
				{ ...halt, depart: time },
				{ ...mill, minDwellSeconds: 60 },
				reverse,
				{ kind: "stop", location: "Mill", depart: at(6, 12) },
			),
		],
		[
			"arriving first when it enters at speed",
			entering(60, { ...halt, arrive: time, minDwellSeconds: 60 }, REMAIN),
		],
		[
			"arriving first when it then reverses",
			entering(0, { ...halt, arrive: time }, reverse, REMAIN),
		],
		[
			"arriving first when it then leaves the same place",
			entering(
				0,
				{ ...halt, arrive: time, minDwellSeconds: 60 },
				{ ...halt, depart: at(6, 7) },
				mill,
				REMAIN,
			),
		],
	])("says nothing of a lone time RailOS reads as booked: %s", (_what, one) => {
		const { text, warnings } = write(one);
		expect(warnings).toEqual([]);
		expect(text.match(/;60(?=,)/g)?.length ?? 0).toBe(
			one.actions.some((a) => a.kind === "stop" && a.minDwellSeconds) ? 1 : 0,
		);
	});

	it.each<[string, Action]>([
		["passes elsewhere", { kind: "pass", time: at(6, 9), location: "Mill" }],
		["stops elsewhere", mill],
	])(
		"takes a new train to start at its first stop when it next %s",
		(_what, next) => {
			const { warnings } = write(
				entering(
					0,
					{ ...halt, depart: time, minDwellSeconds: 60 },
					next,
					REMAIN,
				),
			);
			expect(warnings).toEqual([
				expect.stringContaining('minimum dwell 60 at "Halt" was left out'),
			]);
		},
	);

	it.each<[string, Action]>([
		["no location", { kind: "stop", location: "", depart: time }],
		["no time", { kind: "stop", location: "Halt" }],
		["a command for a name", { kind: "pass", time, location: "cdt" }],
		["a time for a name", { kind: "pass", time, location: "12:30 Halt" }],
		["a time past 95:59", { kind: "changeDirection", time: at(96) }],
		["a bad reference", { kind: "joinedBy", time, otherRef: "*A01" }],
	])("leaves out an action with %s and says so", (_what, action) => {
		const { text, warnings } = write(middle(action));
		expect(entries(text)).toEqual(["1A01,06:00;Sns;1A00,Frh"]);
		expect(warnings).toEqual([
			expect.stringContaining(
				`Service "1A01": action 2 (${action.kind}) was left out:`,
			),
		]);
	});

	const exit = (gx: number): Action => ({
		kind: "finishExit",
		time,
		exits: [{ gx, gy: 0 }],
	});
	it.each<[string, Service]>([
		["no actions", service({ actions: [] })],
		["no finish", service({ actions: [TAKE_OVER] })],
		["no start", service({ actions: [REMAIN] })],
		["two finishes", middle(REMAIN)],
		[
			"no train type",
			service({ actions: [{ kind: "startNew", time, ...pair }, REMAIN] }),
		],
		["a short reference", service({ ref: "A1" })],
		["a reference read as a comment", service({ ref: "*1A01" })],
		["a separator in its reference", service({ ref: "a,1A01" })],
		["an exit off the grid", service({ actions: [TAKE_OVER, exit(0.5)] })],
		[
			"no exit",
			service({
				actions: [TAKE_OVER, { kind: "finishExit", time, exits: [] }],
			}),
		],
		[
			"too much text",
			middle(
				...Array.from(
					{ length: 200 },
					(): Action => ({ kind: "pass", time, location: "x".repeat(60) }),
				),
			),
		],
	])("leaves out a service with %s and keeps the rest", (_what, broken) => {
		const { text, warnings } = write(broken, service({ ref: "2B01" }));
		expect(entries(text)).toEqual(["2B01,06:00;Sns;1A00,Frh"]);
		expect(warnings).toEqual([
			expect.stringContaining(`Service "${broken.ref}" was left out: `),
		]);
	});

	it("says when a service it wrote refers to one it left out", () => {
		const { warnings } = write(
			service({ ref: "1A00", actions: [] }),
			service(),
		);
		expect(warnings.at(-1)).toMatch(/^Service "1A01" refers to "1A00"/);
	});

	it("names a train that has no description after its service", () => {
		const { text, warnings } = write(
			service({
				train: TRAIN,
				actions: [{ kind: "startNew", time, ...pair }, REMAIN],
			}),
		);
		expect(text).toContain("1A01;1A01;0;120");
		expect(warnings).toEqual([
			expect.stringContaining("RailOS needs a description"),
		]);
	});

	it("leaves out a train type and repeats RailOS would refuse", () => {
		const { text, warnings } = write(
			service({
				ref: "1A0X",
				description: ",",
				train: TRAIN,
				repeat: { intervalMinutes: 30, headcodeIncrement: 2, count: 4 },
			}),
		);
		expect(entries(text)).toEqual(["1A0X,06:00;Sns;1A00,Frh"]);
		expect(warnings).toEqual([
			expect.stringContaining("the train type was left out"),
			expect.stringContaining("the description could not be written"),
			expect.stringContaining("its repeats were left out"),
		]);
	});

	it("warns of a repeated reference, an odd start time and an empty file", () => {
		expect(write(service(), service()).warnings).toEqual([
			expect.stringContaining("another service has the same reference"),
		]);
		expect(writeRailosTimetable({ startTime: at(100), services: [] })).toEqual({
			text: "95:59\r\n\0",
			warnings: [
				expect.stringContaining("start time was written as 95:59"),
				expect.stringContaining("has no services"),
			],
		});
	});

	it("writes each comment in its place, past a service it leaves out", () => {
		const { text, warnings } = writeRailosTimetable({
			startTime: at(6),
			services: [service(), service({ ref: "BAD!" }), service({ ref: "1A02" })],
			comments: [
				{ text: "Up; all, day", above: 0 },
				{ text: "", above: 1 },
				{ text: "To \u2192\nBarton", above: 2 },
				{ text: "End", above: 3 },
			],
		});
		expect(entries(text).map((entry) => entry.split(",06")[0])).toEqual([
			"*Up; all, day",
			"1A01",
			"*",
			"*To ? Barton",
			"1A02",
			"*End",
		]);
		expect(warnings).toEqual([
			expect.stringContaining('"BAD!" was left out'),
			'The comment "To \u2192\nBarton" was written as "To ? Barton".',
		]);
	});

	it("cuts a comment that would make RailOS refuse the file", () => {
		const { text, warnings } = writeRailosTimetable({
			startTime: at(6),
			services: [service()],
			comments: [{ text: "x".repeat(20_000), above: 0 }],
		});
		expect(entries(text)[0]).toHaveLength(9999);
		expect(warnings).toEqual([expect.stringContaining("was cut short")]);
	});
});

const minute = fc.integer({ min: 0, max: 80 * 60 }).map((m) => m * 60);
const ref = fc.constantFrom("1A01", "2B02", "AB1C03", "x y 5Z99");
const place = fc.constantFrom(
	"Halt",
	"St. James' Park",
	"1st Caf\xe9",
	"Mill – W",
);
const cell = fc.record({
	gx: fc.integer({ min: -99, max: 99 }),
	gy: fc.integer({ min: -99, max: 99 }),
});
const warning = fc.constantFrom({}, { warning: true });
const flagged = <T extends Action>(action: fc.Arbitrary<T>) =>
	fc.tuple(action, warning).map(([a, w]) => ({ ...a, ...w }));
const kind = <K extends Action["kind"]>(name: K) => fc.constant(name);

const creating = fc.oneof(
	fc.record({ kind: kind("startNew"), time: minute, rear: cell, front: cell }),
	fc.record({
		kind: kind("startNewShuttle"),
		time: minute,
		rear: cell,
		front: cell,
		otherRef: ref,
	}),
);
const continuing = fc.oneof(
	fc.record({ kind: kind("startFromSplit"), time: minute, fromRef: ref }),
	fc.record({ kind: kind("startNewService"), time: minute, fromRef: ref }),
	fc.record({ kind: kind("startFromShuttle"), time: minute, fromRef: ref }),
	fc.record({
		kind: kind("startShuttle"),
		time: minute,
		fromRef: ref,
		otherRef: ref,
	}),
);
const split = {
	time: minute,
	newRef: ref,
	shares: fc.constantFrom({}, { massPercent: 1, powerPercent: 100 }),
};
const intermediate: fc.Arbitrary<Action> = fc.oneof(
	fc
		.record({
			location: place,
			arrive: minute,
			depart: minute,
			dwell: fc.constantFrom({}, { minDwellSeconds: 90 }),
		})
		.map(({ dwell, ...stop }) => ({
			kind: "stop" as const,
			...stop,
			...dwell,
		})),
	fc.record({ kind: kind("pass"), time: minute, location: place }),
	fc.record({ kind: kind("changeDirection"), time: minute }),
	fc
		.record({ kind: fc.constantFrom("frontSplit", "rearSplit"), ...split })
		.map(({ shares, ...rest }) => ({ ...rest, ...shares })),
	fc.record({ kind: kind("joinedBy"), time: minute, otherRef: ref }),
	fc.record({
		kind: kind("changeDescription"),
		time: minute,
		description: place,
	}),
	fc.record({
		kind: kind("changeMaxSpeed"),
		time: minute,
		maxSpeedKmh: fc.integer({ min: 10, max: 400 }),
	}),
);
const finish: fc.Arbitrary<Action> = fc.oneof(
	fc.record({ kind: kind("finishRemainHere") }),
	fc.record({ kind: kind("finishNewService"), time: minute, nextRef: ref }),
	fc.record({ kind: kind("finishJoin"), time: minute, otherRef: ref }),
	fc.record({ kind: kind("finishToShuttle"), time: minute, nextRef: ref }),
	fc.record({
		kind: kind("finishExit"),
		time: minute,
		exits: fc.uniqueArray(cell, {
			minLength: 1,
			maxLength: 3,
			selector: ({ gx, gy }) => `${gx} ${gy}`,
		}),
	}),
	fc.record({
		kind: kind("finishShuttleRemainHere"),
		time: minute,
		otherRef: ref,
	}),
	fc.record({
		kind: kind("finishShuttleNewService"),
		time: minute,
		nextRef: ref,
		otherRef: ref,
	}),
);
const train = fc.record({
	startSpeedKmh: fc.integer({ min: 0, max: 400 }),
	maxSpeedKmh: fc.integer({ min: 10, max: 400 }),
	massTonnes: fc.integer({ min: 101, max: 10_000 }),
	brakeForceTonnes: fc.constantFrom(100, 100.25),
	powerKw: fc.nat({ max: 100_000 }),
});
const repeat = fc.constantFrom(
	{},
	{ repeat: { intervalMinutes: 60, headcodeIncrement: 2, count: 12 } },
);
/** why: a lone time belongs only where the file would read it the same way, and a dwell only on an arrival. */
function settleLoneTimes(actions: Action[], lone: boolean): Action[] {
	let seen = false;
	return actions.map((action) => {
		if (action.kind === "pass") seen = true;
		if (action.kind !== "stop") return action;
		const { arrive, depart, minDwellSeconds: _, ...rest } = action;
		const only = seen ? { arrive } : { depart };
		seen = true;
		return lone ? JSON.parse(JSON.stringify({ ...rest, ...only })) : action;
	});
}
const comment = fc.record({
	text: fc.constantFrom("", "LO to Chingford", " Caf\xe9; \u2013, *x*"),
	above: fc.nat({ max: 4 }),
});
const holdable: fc.Arbitrary<Timetable> = fc
	.tuple(
		fc.record({
			version: fc.constant(1 as const),
			startTime: minute,
			services: fc.uniqueArray(
				fc
					.record({
						ref,
						lead: fc.oneof(
							fc
								.tuple(train, place, flagged(creating))
								.map(([t, d, start]) => ({
									head: { description: d, train: t },
									start,
								})),
							flagged(continuing).map((start) => ({ head: {}, start })),
						),
						middle: fc.array(flagged(intermediate), { maxLength: 6 }),
						lone: fc.boolean(),
						end: flagged(finish).map(({ warning, ...end }) =>
							// why: RailOS allows no warning on these two.
							end.kind === "finishRemainHere" || end.kind === "finishJoin"
								? end
								: { ...end, ...(warning ? { warning } : {}) },
						),
						repeat,
					})
					.map(({ ref, lead, middle, lone, end, repeat }) => ({
						ref,
						...lead.head,
						actions: settleLoneTimes([lead.start, ...middle, end], lone),
						...repeat,
					})),
				{ minLength: 1, maxLength: 4, selector: (s) => s.ref },
			),
		}),
		fc.array(comment, { maxLength: 4 }),
	)
	.map(([timetable, comments]) =>
		withEntries(timetable, entriesOf({ ...timetable, comments })),
	);

describe("writeRailosTimetable round trips", () => {
	it("keeps every timetable a .ttb can hold, without a warning", () => {
		fc.assert(
			fc.property(holdable, (timetable) => {
				const { text, warnings } = writeRailosTimetable(timetable);
				expect(warnings).toEqual([]);
				const back = convertRailosTimetable(text);
				expect(back.warnings).toEqual([]);
				expect(JSON.parse(JSON.stringify(back.timetable))).toEqual(
					JSON.parse(JSON.stringify(timetable)),
				);
			}),
			fuzzParams(),
		);
	});

	it("never throws, and names every service that comes back different", () => {
		fc.assert(
			fc.property(timetableArb, (timetable) => {
				const { text, warnings } = writeRailosTimetable(timetable);
				const back = convertRailosTimetable(text);
				const read = new Map(back.timetable.services.map((s) => [s.ref, s]));
				const about = (one: Service) =>
					warnings.some((w) => w.startsWith(`Service "${one.ref}"`));
				for (const one of timetable.services) {
					const same = read.get(one.ref);
					if (about(one)) continue;
					expect(same).toBeDefined();
					const alone = (services: Service[]): Timetable => ({
						version: 1,
						startTime: 0,
						services,
					});
					expect(meaning(alone(same ? [same] : []))).toEqual(
						meaning(alone([one])),
					);
				}
				if (back.timetable.startTime !== timetable.startTime) {
					expect(warnings.join()).toContain("start time was written as");
				}
			}),
			fuzzParams(),
		);
	});
});
