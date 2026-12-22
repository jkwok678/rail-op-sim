// why: Pixi otherwise compiles shader uploads with `new Function`, which the CSP forbids.
import "pixi.js/unsafe-eval";
import type { ApplicationOptions } from "pixi.js";
import { Application } from "pixi.js";
import { drawOnChange } from "./drawOnChange";

const DEFAULT_OPTIONS: Partial<ApplicationOptions> = {
	backgroundAlpha: 0,
	antialias: true,
	resolution: window.devicePixelRatio || 1,
	autoDensity: true,
};

export async function createPixiApp(
	options?: Partial<ApplicationOptions>,
): Promise<Application> {
	const app = new Application();
	await app.init({
		...DEFAULT_OPTIONS,
		...options,
	});
	drawOnChange(app);
	return app;
}
