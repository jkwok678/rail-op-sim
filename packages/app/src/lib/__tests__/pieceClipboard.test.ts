// @vitest-environment jsdom
import {
	createTrackData,
	type MapPiece,
	ParapetType,
	type SerializedMap,
	StraightType,
	turnPiece,
} from "@rail-op-sim/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PieceClipboard } from "#/lib/pieceClipboard";
import { defined } from "./test-helpers";

const KEY = "copied-piece";

const trackAt = (x: number, y: number): SerializedMap["tracks"][number] => ({
	data: createTrackData("straight", StraightType.STRAIGHTH),
	x,
	y,
	mainSpeed: 200,
	mainLength: 100,
	secondarySpeed: -1,
	secondaryLength: -1,
});

function pieceWith(
	contents: Partial<SerializedMap>,
	size = { width: 3, height: 2 },
): MapPiece {
	return {
		...size,
		contents: {
			version: 1,
			imageSize: 1,
			tracks: [],
			namedLocations: [],
			concourses: [],
			parapets: [],
			texts: [],
			...contents,
		},
	};
}

const line = (width: number) =>
	pieceWith(
		{ tracks: Array.from({ length: width }, (_, x) => trackAt(x, 0)) },
		{ width, height: 1 },
	);

function failOnce(method: "setItem" | "removeItem"): void {
	vi.spyOn(Storage.prototype, method).mockImplementationOnce(() => {
		throw new DOMException("full", "QuotaExceededError");
	});
}

let a: PieceClipboard;
let b: PieceClipboard;

beforeEach(() => {
	a = new PieceClipboard();
	b = new PieceClipboard();
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	localStorage.clear();
});

describe("PieceClipboard", () => {
	it("has nothing to read when nothing was copied", () => {
		expect(a.readFromOtherTab()).toBeNull();
	});

	it("gives a piece written in one tab to another, and only once", () => {
		const piece = pieceWith({
			tracks: [{ ...trackAt(0, 0), linkedTo: [2, 1] }, trackAt(2, 1)],
			parapets: [{ type: ParapetType.PARAPET1, x: 1, y: 1 }],
			texts: [
				{
					x: -4.5,
					y: 9,
					readableText: "Depot",
					font: { family: "sans", pointSize: 12 },
				},
			],
		});
		a.write(piece);
		expect(b.readFromOtherTab()).toEqual(piece);
		expect(b.readFromOtherTab()).toBeNull();
	});

	it("does not give a tab its own piece", () => {
		a.write(line(1));
		expect(a.readFromOtherTab()).toBeNull();
	});

	it("tells a second copy of the same piece from the first", () => {
		a.write(line(1));
		b.write(line(1));
		expect(a.readFromOtherTab()).toEqual(line(1));
	});

	it("gives the last of several copies to every other tab", () => {
		a.write(line(1));
		b.write(line(2));
		expect(a.readFromOtherTab()).toEqual(line(2));
		expect(b.readFromOtherTab()).toBeNull();
		a.write(line(3));
		expect(a.readFromOtherTab()).toBeNull();
		expect(b.readFromOtherTab()).toEqual(line(3));
	});

	describe("when a write fails", () => {
		it("does not take the older piece of another tab for a newer one", () => {
			a.write(line(1));
			failOnce("setItem");
			b.write(line(2));
			expect(b.readFromOtherTab()).toBeNull();
			expect(a.readFromOtherTab()).toBeNull();
		});

		it("does not take it for one when it cannot be removed either", () => {
			a.write(line(1));
			failOnce("setItem");
			failOnce("removeItem");
			b.write(line(2));
			expect(b.readFromOtherTab()).toBeNull();
		});

		it("does not take the older piece for one after its own tab turns it", () => {
			a.write(line(1));
			failOnce("setItem");
			b.write(line(2));
			a.rewrite(line(1));
			expect(b.readFromOtherTab()).toBeNull();
		});

		it("does not offer a turn of the piece that failed over a later copy that failed", () => {
			failOnce("setItem");
			a.write(line(1));
			failOnce("setItem");
			b.write(line(2));
			a.rewrite(line(1));
			expect(b.readFromOtherTab()).toBeNull();
		});

		it("still gives what another tab copies after it", () => {
			failOnce("setItem");
			a.write(line(1));
			b.write(line(2));
			expect(a.readFromOtherTab()).toEqual(line(2));
		});
	});

	describe("rewriting a turned piece", () => {
		const turned = turnPiece(line(2), "right");

		it("replaces the piece it was turned from", () => {
			a.write(line(2));
			a.rewrite(turned);
			expect(a.readFromOtherTab()).toBeNull();
			expect(b.readFromOtherTab()).toEqual(turned);
		});

		it("reaches a tab that has already read the piece", () => {
			a.write(line(2));
			b.readFromOtherTab();
			a.rewrite(turned);
			expect(b.readFromOtherTab()).toEqual(turned);
		});

		it("leaves a newer copy from another tab alone", () => {
			a.write(line(2));
			b.write(line(3));
			a.rewrite(turned);
			expect(b.readFromOtherTab()).toBeNull();
			expect(a.readFromOtherTab()).toEqual(line(3));
		});
	});

	describe("checks what it reads", () => {
		const store = (value: unknown) =>
			localStorage.setItem(KEY, JSON.stringify(value));
		const entry = (piece: MapPiece) => ({ id: "x", ...piece });

		it("and takes a good entry", () => {
			store(entry(line(1)));
			expect(a.readFromOtherTab()).toEqual(line(1));
		});

		it.each<[string, unknown]>([
			["another shape", { hello: 1 }],
			["null", null],
			["no id", line(1)],
			["no width", { ...entry(line(1)), width: undefined }],
			["a width of zero", { ...entry(line(1)), width: 0 }],
			["a negative height", { ...entry(line(1)), height: -1 }],
			["a width that is not whole", { ...entry(line(1)), width: 1.5 }],
			["contents that are no map", { ...entry(line(1)), contents: {} }],
			[
				"a map of another version",
				{ ...entry(line(1)), contents: { ...line(1).contents, version: 2 } },
			],
			[
				"a damaged track",
				{
					...entry(line(1)),
					contents: { ...line(1).contents, tracks: [{ x: 0, y: 0 }] },
				},
			],
			["track right of it", entry(pieceWith({ tracks: [trackAt(3, 0)] }))],
			["track above it", entry(pieceWith({ tracks: [trackAt(0, 2)] }))],
			["track left of it", entry(pieceWith({ tracks: [trackAt(-1, 0)] }))],
			["track between cells", entry(pieceWith({ tracks: [trackAt(0.5, 0)] }))],
			[
				"a link to outside it",
				entry(pieceWith({ tracks: [{ ...trackAt(0, 0), linkedTo: [9, 0] }] })),
			],
			[
				"a named location outside it",
				entry(pieceWith({ namedLocations: [{ x: 0, y: 5 }] })),
			],
			[
				"a concourse outside it",
				entry(pieceWith({ concourses: [{ x: 5, y: 0 }] })),
			],
			[
				"a parapet outside it",
				entry(
					pieceWith({
						parapets: [{ type: ParapetType.PARAPET1, x: 0, y: -1 }],
					}),
				),
			],
		])("and ignores %s", (_, value) => {
			store(value);
			expect(a.readFromOtherTab()).toBeNull();
		});

		it("and ignores what is not JSON, until a good piece takes its place", () => {
			localStorage.setItem(KEY, "{");
			expect(a.readFromOtherTab()).toBeNull();
			b.write(line(1));
			expect(a.readFromOtherTab()).toEqual(line(1));
		});
	});

	it("does nothing when storage is blocked", () => {
		const blocked = vi.fn(() => {
			throw new DOMException("blocked", "SecurityError");
		});
		vi.stubGlobal("localStorage", {
			getItem: blocked,
			setItem: blocked,
			removeItem: blocked,
		});
		a.write(line(1));
		a.rewrite(line(1));
		expect(a.readFromOtherTab()).toBeNull();
		expect(blocked).toHaveBeenCalled();
	});

	it("stores each piece under one key, so an older one does not take up room", () => {
		a.write(line(1));
		b.write(line(2));
		expect(localStorage).toHaveLength(1);
		expect(defined(localStorage.getItem(KEY))).toContain('"width":2');
	});

	it("does not take a piece whose parts cannot be built together", () => {
		const upright = {
			...trackAt(0, 0),
			data: createTrackData("straight", StraightType.STRAIGHTV),
		};
		const piece = pieceWith({ tracks: [trackAt(0, 0), upright] });
		a.write(piece);
		expect(b.readFromOtherTab()).toBeNull();
	});

	it("says whether other tabs can read the piece", () => {
		expect(a.write(line(1))).toBe(true);
		failOnce("setItem");
		expect(a.write(line(1))).toBe(false);
	});
});
