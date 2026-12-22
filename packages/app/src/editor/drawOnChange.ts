import { type Container, type Ticker, UPDATE_PRIORITY } from "pixi.js";

type RenderGroup = NonNullable<Container["renderGroup"]>;

export interface DrawableApp {
	stage: Container;
	ticker: Ticker;
	canvas: EventTarget;
	renderer: { on(event: "resize", listener: () => void): unknown };
	render(): void;
}

/**
 * why: these are the lists Pixi itself works through and empties on each draw,
 * so no layer has to ask for a redraw and none can forget to. Pixi marks them
 * `@advanced`, so an upgrade may change them; the tests would show it.
 */
function groupChanged(group: RenderGroup): boolean {
	return (
		group.structureDidChange ||
		group.childrenRenderablesToUpdate.index > 0 ||
		Object.values(group.childrenToUpdate).some((level) => level.index > 0) ||
		group.renderGroupChildren.some(groupChanged)
	);
}

/**
 * why: Pixi draws on every tick, even when nothing moved. The ticker still
 * runs, because keyboard panning moves the map from it.
 */
export function drawOnChange(app: DrawableApp): void {
	// why: a new, resized or restored canvas is blank, which the scene does not record.
	let blank = true;
	const markBlank = () => {
		blank = true;
	};
	app.renderer.on("resize", markBlank);
	app.canvas.addEventListener("webglcontextrestored", markBlank);

	app.ticker.remove(app.render, app);
	app.ticker.add(
		() => {
			const { renderGroup } = app.stage;
			if (!blank && renderGroup && !groupChanged(renderGroup)) return;
			blank = false;
			app.render();
		},
		undefined,
		// why: after everything that moves the scene in the same tick.
		UPDATE_PRIORITY.LOW,
	);
}
