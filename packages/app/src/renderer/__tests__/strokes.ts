import type { Graphics } from "pixi.js";

/** The strokes a Graphics holds, in the order they are drawn. */
export const strokes = (graphics: Graphics) =>
	graphics.context.instructions.flatMap((instruction) =>
		instruction.action === "stroke"
			? [
					{
						color: instruction.data.style.color,
						width: instruction.data.style.width,
					},
				]
			: [],
	);
