import { SignalAspect, SignalType } from "@rail-op-sim/shared";
import { describe, expect, it } from "vitest";
import { art } from "#/assets/art";
import { signalArt } from "#/lib/operateArt";
import { flipSignal, signalTrackLie } from "#/lib/signalHand";
import {
	ASPECT_SVG_MAP,
	loadRawSvg,
	loadRawSvgByFilename,
	trackArtFile,
} from "#/lib/svgMap";
import { defined } from "./test-helpers";

const svgOf = (file: string): string => defined(art.get(file), file);

/** The colour of each pixel the drawing paints, keyed "x,y". */
function pixels(svg: string): Map<string, string> {
	const out = new Map<string, string>();
	const rects = svg.matchAll(
		/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)" fill="([^"]+)"\/>/g,
	);
	for (const [, x, y, w, h, fill = ""] of rects) {
		for (let i = 0; i < Number(w); i++) {
			for (let j = 0; j < Number(h); j++) {
				out.set(`${Number(x) + i},${Number(y) + j}`, fill);
			}
		}
	}
	return out;
}

const TRACK_FILES = {
	level: "straightH.svg",
	upright: "straightV.svg",
	leftUpDiagonal: "straightLeftUp.svg",
	rightUpDiagonal: "straightRightUp.svg",
};

/** Which side of the track a pixel is on: 1, -1, or 0 on the centre line. */
const SIDE = {
	level: (_x: number, y: number) => Math.sign(y - 7.5),
	upright: (x: number) => Math.sign(x - 7.5),
	leftUpDiagonal: (x: number, y: number) => Math.sign(x - y),
	rightUpDiagonal: (x: number, y: number) => Math.sign(x + y - 15),
};

const SIGNAL_FILES = [...art.keys()].filter((f) => /^(signal|shunt)/.test(f));
const signals = SIGNAL_FILES.map((file) => {
	const lie = defined(signalTrackLie(file), file);
	const track = new Set(pixels(svgOf(TRACK_FILES[lie])).keys());
	const sidesOf = (svg: string) =>
		new Set(
			[...pixels(svg).keys()]
				.filter((at) => !track.has(at))
				.map((at) => {
					const [x = 0, y = 0] = at.split(",").map(Number);
					return SIDE[lie](x, y);
				})
				// Some diagonals fill the corner of the track, which the plain track leaves out.
				.filter((side) => side !== 0),
		);
	return { file, lie, track, sidesOf, svg: svgOf(file) };
});

describe("signal art on the right", () => {
	it("covers every signal file operate mode and the editor can draw", () => {
		// 8 directions × (red, yellow, double yellow, green, calling-on, failed, and 3 shunt).
		expect(SIGNAL_FILES).toHaveLength(8 * 9);
		const drawn = Object.values(SignalType).flatMap((subtype) => [
			trackArtFile(subtype),
			trackArtFile(subtype, SignalAspect.SHUNT),
			...[0, 1, 2, 3].flatMap((lamp) =>
				[false, true].flatMap((callingOn) =>
					[SignalAspect.FOUR_ASPECT, SignalAspect.SHUNT].flatMap(
						(capability) =>
							signalArt(subtype, lamp, capability, callingOn) ?? [],
					),
				),
			),
		]);
		for (const file of drawn) expect(SIGNAL_FILES).toContain(file);
	});

	it.each(signals)("reads every shape in $file", ({ svg }) => {
		expect(svg).toContain('viewBox="0 0 16 16"');
		const shapes = svg.match(/<(?!\/?svg)[^>]+>/g) ?? [];
		expect(shapes.length).toBeGreaterThan(0);
		for (const shape of shapes) expect(pixels(shape).size).toBeGreaterThan(0);
	});

	it.each(signals)("flips $file back to the same file", ({ svg, lie }) => {
		expect(flipSignal(svg, lie)).not.toBe(svg);
		expect(flipSignal(flipSignal(svg, lie), lie)).toBe(svg);
	});

	it.each(signals)(
		"keeps the track still in $file",
		({ file, svg, lie, track }) => {
			const before = pixels(svg);
			const after = pixels(flipSignal(svg, lie));
			// The calling-on lights are drawn over the red signal, so they have no track of their own.
			const rail = file.includes("CallingOn") ? undefined : "#000000";
			for (const at of track) {
				expect(before.get(at), at).toBe(rail);
				expect(after.get(at), at).toBe(rail);
			}
		},
	);

	it.each(signals)(
		"moves the signal in $file across the track",
		({ svg, lie, sidesOf }) => {
			const [side = 0, ...others] = sidesOf(svg);
			expect(others).toEqual([]);
			expect([...sidesOf(flipSignal(svg, lie))]).toEqual([-side]);
		},
	);
});

describe("loading a preview's art", () => {
	it("flips a signal only when signals are on the right", async () => {
		const svg = svgOf("signalLeft.svg");
		expect(await loadRawSvg("SIGNALLEFT")).toBe(svg);
		expect(await loadRawSvg("SIGNALLEFT", true)).toBe(flipSignal(svg, "level"));
		expect(await loadRawSvgByFilename("shuntUpRed.svg", true)).toBe(
			flipSignal(svgOf("shuntUpRed.svg"), "upright"),
		);
	});

	it("leaves all other art as it is", async () => {
		const others = [...art.keys()].filter((f) => !SIGNAL_FILES.includes(f));
		expect(others).toEqual(
			expect.arrayContaining(Object.values(ASPECT_SVG_MAP)),
		);
		for (const file of others) {
			expect(await loadRawSvgByFilename(file, true), file).toBe(svgOf(file));
		}
	});
});
