import {
	flyoverTopLinks,
	getLinksForSubtype,
	getRails,
	type Map as Map_,
	oppositeLink,
	type Rail,
	type Track,
} from "@rail-op-sim/shared";
import { Graphics } from "pixi.js";
import type { HeatmapKind } from "#/lib/displaySettings";
import { CELL_SIZE } from "#/lib/grid";
import { heatmapColor } from "#/renderer/heatmap";
import { strokePath } from "#/renderer/layers/RouteLayer";
import { type Point, segPath } from "#/renderer/operateGeometry";

/** why: wider than the rails in the art, so none of their colour shows beside the line. */
const LINE_WIDTH = CELL_SIZE * 0.2;
const OUTLINE_WIDTH = CELL_SIZE * 0.3;
/** why: mid grey stands out from a light and a dark map alike, where yellow or blue alone would be lost on one of them. */
const OUTLINE_COLOR = 0x808080;

export interface HeatmapLayer {
	container: Graphics;
	draw(map: Map_, kind: HeatmapKind, redHigh: boolean): void;
	clear(): void;
}

/** why: a buffer, exit or link has one link and so no rail, but its art runs across the whole cell. */
function railsOf({ data }: Track): Rail[] {
	const rails = getRails(data.kind, data.subtype);
	const [only] = getLinksForSubtype(data.kind, data.subtype);
	if (rails.length > 0 || only === undefined) return rails;
	return [{ a: only, b: oppositeLink(only), secondary: false }];
}

function railValue(track: Track, kind: HeatmapKind, secondary: boolean) {
	if (kind === "speed") {
		return secondary
			? track.getTrackSecondarySpeed()
			: track.getTrackMainSpeed();
	}
	return secondary
		? track.getTrackSecondaryLength()
		: track.getTrackMainLength();
}

/** why: a flyover's lower rail passes under the other, and a switch's shared part shows its main rail. */
function isLowerRail({ data }: Track, rail: Rail): boolean {
	const top = flyoverTopLinks(data.subtype);
	return top ? !top.includes(rail.a) : rail.secondary;
}

type PathsByColor = Map<number, Point[][]>;

function addPath(paths: PathsByColor, color: number, path: Point[]): void {
	const sameColor = paths.get(color);
	if (sameColor) sameColor.push(path);
	else paths.set(color, [path]);
}

export function createHeatmapLayer(): HeatmapLayer {
	const container = new Graphics({ label: "heatmap" });

	const strokeAll = (paths: Point[][], color: number, width: number): void => {
		for (const path of paths) strokePath(container, path);
		container.stroke({ width, color, cap: "butt", join: "round" });
	};

	return {
		container,
		draw(map, kind, redHigh) {
			// why: most track shares a few values, so one stroke for each colour is far fewer than one for each rail.
			const lower: PathsByColor = new Map();
			const upper: PathsByColor = new Map();
			map.forEachTrack((track) => {
				const cell = { gx: track.getLocationX(), gy: track.getLocationY() };
				for (const rail of railsOf(track)) {
					addPath(
						isLowerRail(track, rail) ? lower : upper,
						heatmapColor(kind, railValue(track, kind, rail.secondary), redHigh),
						segPath({ ...cell, entry: rail.a, exit: rail.b, from: 0, to: 1 }),
					);
				}
			});
			container.clear();
			const colored = [...lower, ...upper];
			if (colored.length === 0) return;
			strokeAll(
				colored.flatMap(([, paths]) => paths),
				OUTLINE_COLOR,
				OUTLINE_WIDTH,
			);
			for (const [color, paths] of colored) {
				strokeAll(paths, color, LINE_WIDTH);
			}
		},
		clear() {
			container.clear();
		},
	};
}
