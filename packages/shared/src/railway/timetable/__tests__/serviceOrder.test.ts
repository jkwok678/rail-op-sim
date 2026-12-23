import { describe, expect, it } from "vitest";
import {
	insertServiceBelow,
	moveService,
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

describe("insertServiceBelow", () => {
	it("goes below the one named, or at the end", () => {
		const from = timetable("1A01", "2B01");
		const below = insertServiceBelow(from, "1A01", service("3C01"));
		expect(refs(below.timetable)).toEqual(["1A01", "3C01", "2B01"]);
		const last = insertServiceBelow(from, null, service("3C01"));
		expect(refs(last.timetable)).toEqual(["1A01", "2B01", "3C01"]);
		expect(refs(from)).toEqual(["1A01", "2B01"]);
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
		const added = insertServiceBelow(
			timetable(...taken),
			null,
			service(wanted),
		);
		expect(added.ref).toBe(given);
		expect(added.timetable.services.at(-1)?.ref).toBe(given);
	});

	it("adds a prefix once all hundred numbers are taken", () => {
		const all = Array.from(
			{ length: 100 },
			(_, n) => `1A${String(n).padStart(2, "0")}`,
		);
		expect(
			insertServiceBelow(timetable(...all), null, service("1A50")).ref,
		).toBe("2-1A50");
	});
});

describe("moveService", () => {
	const from = timetable("1A01", "2B01", "3C01");

	it("swaps with the neighbour", () => {
		expect(refs(moveService(from, "2B01", -1))).toEqual([
			"2B01",
			"1A01",
			"3C01",
		]);
		expect(refs(moveService(from, "2B01", 1))).toEqual([
			"1A01",
			"3C01",
			"2B01",
		]);
	});

	it("does nothing at either end, or for a service that is not there", () => {
		expect(moveService(from, "1A01", -1)).toBe(from);
		expect(moveService(from, "3C01", 1)).toBe(from);
		expect(moveService(from, "9Z99", 1)).toBe(from);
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
