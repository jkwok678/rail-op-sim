import type { Cell } from "@rail-op-sim/shared";
import { Container, Graphics } from "pixi.js";
import { CELL_SIZE, gridToWorld } from "#/lib/grid";

const OUTLINE_WIDTH = CELL_SIZE * 0.1;
const CORNER = CELL_SIZE * 0.25;
const ON_LIGHT = 0x000000;
const ON_DARK = 0xffffff;

export interface FailureLayer {
	container: Container;
	draw(failures: readonly Cell[]): void;
	setDark(dark: boolean): void;
	/** why: an outline is lost when zoomed out, so a solid square flashes there instead, as in RailOS. */
	show(zoomedOut: boolean, flashOn: boolean): void;
}

export function createFailureLayer(): FailureLayer {
	const container = new Container();
	container.label = "failures";
	const outlines = new Graphics({ label: "failure outlines" });
	const solids = new Graphics({ label: "failure solids" });
	solids.visible = false;
	container.addChild(outlines, solids);
	container.tint = ON_LIGHT;

	return {
		container,
		draw(failures) {
			outlines.clear();
			solids.clear();
			for (const { gx, gy } of failures) {
				const { x, y } = gridToWorld(gx, gy);
				const left = x - CELL_SIZE / 2;
				const top = y - CELL_SIZE / 2;
				// why: white takes any tint, so a change of theme needs no drawing.
				outlines
					.roundRect(left, top, CELL_SIZE, CELL_SIZE, CORNER)
					.stroke({ width: OUTLINE_WIDTH, color: 0xffffff, alignment: 1 });
				solids
					.roundRect(left, top, CELL_SIZE, CELL_SIZE, CORNER)
					.fill(0xffffff);
			}
		},
		setDark(dark) {
			container.tint = dark ? ON_DARK : ON_LIGHT;
		},
		show(zoomedOut, flashOn) {
			outlines.visible = !zoomedOut;
			solids.visible = zoomedOut && flashOn;
		},
	};
}
