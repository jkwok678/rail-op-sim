import {
	createEmptyTimetable,
	createEngine,
	Map as Map_,
	serializeMap,
} from "@rail-op-sim/shared";
import { describe, expect, it } from "vitest";
import { engineToHostSchema, parseHostMessage } from "#/transport/schemas";
import { trainView } from "../../lib/__tests__/test-helpers";

describe("parseHostMessage", () => {
	it("accepts each command the engine understands", () => {
		for (const cmd of [
			{ type: "run" },
			{ type: "pause" },
			{ type: "setSpeed", speed: 4 },
			{ type: "jumpClock", minutes: 10 },
			{ type: "acknowledge", id: 1 },
			{ type: "setDelayMode", mode: "major" },
			{ type: "setFailureMode", mode: "major" },
			{ type: "checkRouteStart", at: { gx: 1, gy: 2 }, kind: "auto" },
			{
				type: "setRoute",
				via: [],
				from: { gx: 1, gy: 0 },
				to: { gx: 5, gy: 0 },
				kind: "preferred",
			},
			{ type: "setAllAutoRoutes" },
			{ type: "cancelRoute", at: { gx: 3, gy: 0 } },
			{ type: "cancelRoute", at: { gx: 3, gy: 0 }, lock: true },
			{ type: "togglePoints", at: { gx: 3, gy: 0 } },
			{ type: "toggleCrossing", at: { gx: 3, gy: 0 } },
			{ type: "takeControl", trainId: 1 },
			{ type: "restoreTimetable", trainId: 1 },
			{ type: "moveForwards", trainId: 1 },
			{ type: "stop", trainId: 1 },
			{ type: "changeDirection", trainId: 1 },
			{ type: "stepForward", trainId: 1 },
			{ type: "passRed", trainId: 1 },
			{ type: "removeTrain", trainId: 1 },
			{ type: "signallerJoin", trainId: 1 },
			{ type: "skipActions", trainId: 1, toIndex: 2 },
			{ type: "becomeNewService", trainId: 1 },
			{ type: "setReminder", trainId: 1, reminder: "Check path" },
			{ type: "setReminder", trainId: 1, reminder: null },
			{ type: "setActionReminder", trainId: 1, index: 4, departure: true },
			{ type: "setTrainFailureRate", hours: 24 },
			{ type: "repairTrain", trainId: 1 },
		]) {
			expect(
				parseHostMessage({ type: "command", id: 1, cmd }).ok,
				cmd.type,
			).toBe(true);
		}
	});

	it("lets the lock flag through on a route cancel, and refuses one that is not a boolean", () => {
		const cmd = { type: "cancelRoute", at: { gx: 3, gy: 0 }, lock: true };
		expect(parseHostMessage({ type: "command", id: 1, cmd })).toEqual({
			ok: true,
			message: { type: "command", id: 1, cmd },
		});
		const bad = { ...cmd, lock: "yes" };
		expect(parseHostMessage({ type: "command", id: 1, cmd: bad }).ok).toBe(
			false,
		);
	});

	it("keeps the flags on a refusal and rejects a lock flag that is not true", () => {
		const parse = (result: unknown) =>
			engineToHostSchema.safeParse({ type: "command_result", id: 1, result });
		const refused = { ok: false, message: "A train is too close." };
		expect(parse({ ...refused, canLock: true })).toMatchObject({
			success: true,
			data: { result: { canLock: true } },
		});
		expect(parse({ ...refused, announced: true })).toMatchObject({
			success: true,
			data: { result: { announced: true } },
		});
		expect(parse(refused).success).toBe(true);
		expect(parse({ ...refused, canLock: false }).success).toBe(false);
		expect(parse({ ...refused, canLock: "yes" }).success).toBe(false);
	});

	it("accepts a request for the whole log, and the engine's answer", () => {
		expect(parseHostMessage({ type: "requestLog", id: 3 }).ok).toBe(true);
		expect(parseHostMessage({ type: "requestLog" }).ok).toBe(false);
		const lines = [{ time: 1, level: "info", text: "06:00:01: hello" }];
		expect(
			engineToHostSchema.safeParse({
				type: "full_log",
				id: 3,
				lines,
				cut: false,
			}).success,
		).toBe(true);
		expect(
			engineToHostSchema.safeParse({ type: "full_log", id: 3, lines }).success,
		).toBe(false);
	});

	it("rejects an unknown command or a malformed cell", () => {
		expect(
			parseHostMessage({ type: "command", id: 1, cmd: { type: "fly" } }).ok,
		).toBe(false);
		const bad = parseHostMessage({
			type: "command",
			id: 1,
			cmd: { type: "cancelRoute", at: { gx: "3" } },
		});
		expect(bad.ok).toBe(false);
	});

	it("parses a load's map and timetable", () => {
		const map = serializeMap(new Map_());
		const timetable = createEmptyTimetable();
		const ok = parseHostMessage({ type: "load", map, timetable });
		expect(ok).toEqual({
			ok: true,
			message: { type: "load", map, timetable },
		});
		expect(parseHostMessage({ type: "nonsense" }).ok).toBe(false);
	});

	it("rejects a load whose map or timetable does not parse", () => {
		const map = serializeMap(new Map_());
		const timetable = createEmptyTimetable();
		const noMap = parseHostMessage({ type: "load", map: {}, timetable });
		expect(noMap).toMatchObject({
			ok: false,
			error: expect.stringContaining("Unsupported map version"),
		});
		const badTrack = parseHostMessage({
			type: "load",
			map: {
				...map,
				tracks: [
					{
						data: { kind: "straight", subtype: "SWITCH1" },
						x: 0,
						y: 0,
						mainSpeed: 1,
						mainLength: 1,
						secondarySpeed: -1,
						secondaryLength: -1,
					},
				],
			},
			timetable,
		});
		expect(badTrack).toMatchObject({
			ok: false,
			error: expect.stringContaining("tracks.0.data.subtype"),
		});
		const noTimetable = parseHostMessage({
			type: "load",
			map,
			timetable: { version: 1 },
		});
		expect(noTimetable.ok).toBe(false);
	});
});

describe("engineToHostSchema", () => {
	it("accepts what an engine publishes and rejects a view that is not an object", () => {
		const engine = createEngine({
			map: new Map_(),
			timetable: createEmptyTimetable(),
		});
		expect(
			engineToHostSchema.safeParse({
				type: "state_update",
				view: engine.view(),
			}).success,
		).toBe(true);
		expect(
			engineToHostSchema.safeParse({
				type: "state_changes",
				changes: engine.drainChanges(),
			}).success,
		).toBe(true);
		expect(
			engineToHostSchema.safeParse({ type: "state_changes", changes: null })
				.success,
		).toBe(false);
		const longRef = engineToHostSchema.safeParse({
			type: "state_changes",
			changes: { trains: [trainView({ longServiceRef: "5-1A01" })] },
		});
		expect(longRef.success && longRef.data).toMatchObject({
			changes: { trains: [{ longServiceRef: "5-1A01" }] },
		});
		expect(engineToHostSchema.safeParse({ type: "ready" }).success).toBe(true);
		expect(
			engineToHostSchema.safeParse({
				type: "log",
				lines: [{ time: 1, level: "info", text: "hello" }],
			}).success,
		).toBe(true);
		const withScreen = engineToHostSchema.safeParse({
			type: "log",
			lines: [{ time: 1, level: "warning", text: "t", screen: "00:00:01: t" }],
		});
		expect(withScreen.success && withScreen.data).toMatchObject({
			lines: [{ screen: "00:00:01: t" }],
		});
		expect(
			engineToHostSchema.safeParse({
				type: "timetables",
				rows: { 3: [{ time: "06:00", label: "Ashfield" }] },
			}).success,
		).toBe(true);
		expect(
			engineToHostSchema.safeParse({ type: "timetables", rows: { "3a": [] } })
				.success,
		).toBe(false);
		expect(
			engineToHostSchema.safeParse({
				type: "command_result",
				id: 1,
				result: { ok: true },
			}).success,
		).toBe(true);
		expect(
			engineToHostSchema.safeParse({
				type: "command_result",
				id: 1,
				result: { ok: false },
			}).success,
		).toBe(false);
		expect(
			engineToHostSchema.safeParse({ type: "error", message: "stopped" })
				.success,
		).toBe(true);
		expect(
			engineToHostSchema.safeParse({ type: "state_update", view: null })
				.success,
		).toBe(false);
	});
});
