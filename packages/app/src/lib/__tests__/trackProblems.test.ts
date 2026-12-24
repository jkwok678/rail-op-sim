import {
	createTrackData,
	getConnectivityReport,
	Map as Map_,
	StraightType,
} from "@rail-op-sim/shared";
import { describe, expect, it } from "vitest";
import { nextIssue, problemCells } from "#/lib/trackProblems";

const A = { gx: 1, gy: 1 };
const B = { gx: 2, gy: 1 };
const C = { gx: 3, gy: 1 };

describe("nextIssue", () => {
	it("starts at the first, steps on, and goes round", () => {
		expect(nextIssue([A, B], null)).toEqual(A);
		expect(nextIssue([A, B], A)).toEqual(B);
		expect(nextIssue([A, B], B)).toEqual(A);
	});

	it("starts again once the one shown is fixed", () => {
		expect(nextIssue([A, C], B)).toEqual(A);
	});

	it("keeps its place when an earlier one is fixed", () => {
		expect(nextIssue([B, C], B)).toEqual(C);
	});

	it("has nowhere to go without any", () => {
		expect(nextIssue([], A)).toBeNull();
	});
});

it("lists a piece with several faults once", () => {
	const map = new Map_();
	map.addTrack(createTrackData("straight", StraightType.STRAIGHTH), 4, 2);
	const report = getConnectivityReport(map);
	expect(report.dangling).toHaveLength(1);
	expect(report.undirected).toHaveLength(1);
	expect(problemCells(report)).toEqual([{ gx: 4, gy: 2 }]);
});
