import { describe, expect, it } from "vitest";
import { withEntries } from "../entries";
import {
	entriesInOrder,
	insertEntryBelow,
	moveEntry,
	type ServiceOrder,
	servicesInOrder,
} from "../serviceOrder";
import type { Service, Timetable } from "../types";

const service = (ref: string): Service => ({ ref, actions: [] });

const timetable = (...refs: string[]): Timetable => ({
	version: 1,
	startTime: 0,
	services: refs.map(service),
});

const refs = (from: Timetable) => from.services.map((s) => s.ref);

/** why: a star marks a comment, as in a .ttb. */
const list = (...names: string[]): Timetable =>
	withEntries(
		timetable(),
		names.map((name) =>
			name.startsWith("*")
				? { kind: "comment", text: name }
				: { kind: "service", service: service(name) },
		),
	);

const shown = (from: Timetable, order: ServiceOrder = "timetable") =>
	entriesInOrder(from, order).map((entry) =>
		entry.kind === "service" ? entry.service.ref : entry.text,
	);

const insertService = (into: Timetable, above: number | null, ref: string) =>
	insertEntryBelow(into, above, { kind: "service", service: service(ref) });

describe("insertEntryBelow", () => {
	it("goes below the place named, or at the end", () => {
		const from = timetable("1A01", "2B01");
		const below = insertService(from, 0, "3C01");
		expect(refs(below.timetable)).toEqual(["1A01", "3C01", "2B01"]);
		expect(below.at).toBe(1);
		const last = insertService(from, null, "3C01");
		expect(refs(last.timetable)).toEqual(["1A01", "2B01", "3C01"]);
		expect(refs(from)).toEqual(["1A01", "2B01"]);
	});

	it.each([
		[0, ["*Up", "9Z99", "1A01", "*Down", "2B01", "*End"]],
		[1, ["*Up", "1A01", "9Z99", "*Down", "2B01", "*End"]],
		[null, ["*Up", "1A01", "*Down", "2B01", "*End", "9Z99"]],
	])("leaves comments in place around a service below %s", (above, after) => {
		const from = list("*Up", "1A01", "*Down", "2B01", "*End");
		const added = insertService(from, above, "9Z99");
		expect(shown(added.timetable)).toEqual(after);
		expect(shown(added.timetable)[added.at]).toBe("9Z99");
	});

	it.each([
		["keeps a free reference", ["2B01"], "1A01", "1A01"],
		["counts up", ["1A01"], "1A01", "1A02"],
		["skips the taken", ["1A01", "1A02", "1A03"], "1A01", "1A04"],
		["wraps from 99 to 00", ["1A99"], "1A99", "1A00"],
		["keeps a prefix", ["2-1A09"], "2-1A09", "2-1A10"],
		["falls back without two digits", ["SHUNT"], "SHUNT", "2-SHUNT"],
		["falls back after one digit", ["1AB1"], "1AB1", "2-1AB1"],
	])("%s", (_, taken, wanted, given) => {
		const added = insertService(timetable(...taken), null, wanted);
		expect(added.timetable.services.at(-1)?.ref).toBe(given);
	});

	it("adds a prefix once all hundred numbers are taken", () => {
		const all = Array.from(
			{ length: 100 },
			(_, n) => `1A${String(n).padStart(2, "0")}`,
		);
		const added = insertService(timetable(...all), null, "1A50");
		expect(refs(added.timetable).at(-1)).toBe("2-1A50");
	});
});

describe("moveEntry", () => {
	const from = list("1A01", "*Down", "2B01");

	it.each([
		["a service up past a heading", 2, -1, ["1A01", "2B01", "*Down"]],
		["a service down past a heading", 0, 1, ["*Down", "1A01", "2B01"]],
		["a heading up", 1, -1, ["*Down", "1A01", "2B01"]],
		["a heading down", 1, 1, ["1A01", "2B01", "*Down"]],
	] as const)("moves %s", (_, at, direction, after) => {
		expect(shown(moveEntry(from, at, direction))).toEqual(after);
	});

	it("does nothing at either end, or for a place that is not there", () => {
		expect(moveEntry(from, 0, -1)).toBe(from);
		expect(moveEntry(from, 2, 1)).toBe(from);
		expect(moveEntry(from, -1, 1)).toBe(from);
	});
});

describe("entriesInOrder", () => {
	const from = list("2B01", "*Up", "1A01", "*Down");

	it("puts comments first in a sorted list, in their own order", () => {
		expect(shown(from)).toEqual(["2B01", "*Up", "1A01", "*Down"]);
		expect(shown(from, "reference")).toEqual(["*Up", "*Down", "1A01", "2B01"]);
		expect(entriesInOrder(from, "reference").map((e) => e.at)).toEqual([
			0, 1, 1, 0,
		]);
	});
});

describe("servicesInOrder", () => {
	const at = (ref: string, time: number): Service => ({
		ref,
		actions: [
			{ kind: "pass", time, location: "Ashfield" },
			{ kind: "pass", time: 0, location: "Barton" },
		],
	});
	const services: Service[] = [
		service("2B01"),
		at("a1", 200),
		{ ref: "2-1A01", actions: [{ kind: "finishRemainHere" }] },
		at("1A01", 300),
		at("Z9", 200),
		at("1A01", 100),
	];

	it.each([
		["timetable", [0, 1, 2, 3, 4, 5]],
		["reference", [3, 5, 2, 0, 4, 1]],
		["time", [5, 1, 4, 3, 0, 2]],
	] as const)(
		"gives each service's stored place, in %s order",
		(order, places) => {
			const shown = servicesInOrder(services, order);
			expect(shown.map((s) => s.at)).toEqual(places);
			for (const { service, at } of shown) expect(service).toBe(services[at]);
		},
	);
});
