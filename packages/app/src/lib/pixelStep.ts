import { RAILOS_PIXEL } from "#/lib/grid";

/** why: the choices RailOS gives, in its own pixels, sixteen to a cell. */
export const PIXEL_STEPS = [1, 2, 4, 8, 16] as const;

export type PixelStep = (typeof PIXEL_STEPS)[number];

/** why: `origin` is one place on the grid of steps, in world pixels. */
export function snapToStep(
	world: number,
	step: PixelStep | null,
	origin: number,
): number {
	if (step === null) return world;
	const size = step * RAILOS_PIXEL;
	return Math.round((world - origin) / size) * size + origin;
}
