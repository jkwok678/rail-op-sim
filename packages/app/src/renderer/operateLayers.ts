import type { Cell, SimView } from "@rail-op-sim/shared";
import type { Container } from "pixi.js";
import { crossingArt, crossingsChanging, operateArt } from "#/lib/operateArt";
import { every } from "#/lib/timers";
import type { ElementLayer } from "#/renderer/layers/ElementLayer";
import { createRouteLayer } from "#/renderer/layers/RouteLayer";
import type { TrackLayer } from "#/renderer/layers/TrackLayer";
import { createTrainLayer } from "#/renderer/layers/TrainLayer";

const FLASH_MS = 250;

/** why: passed in so the renderer stays decoupled from application stores. */
export interface OperateLayersSource {
	isOperateMode(): boolean;
	getView(): SimView | null;
	subscribeMode(onChange: () => void): () => void;
	subscribeView(onChange: () => void): () => void;
	getRouteMarks(): readonly Cell[];
	subscribeRouteMarks(onChange: () => void): () => void;
}

export function attachOperateLayers(
	world: Container,
	track: Pick<TrackLayer, "setOverrides">,
	elements: Pick<ElementLayer, "setLevelCrossingArt">,
	source: OperateLayersSource,
): () => void {
	const routes = createRouteLayer();
	const trains = createTrainLayer();
	// why: routes are added first so trains draw over them.
	world.addChild(routes.container, trains.container);

	let flashOn = true;
	const currentView = () => (source.isOperateMode() ? source.getView() : null);

	const syncFlashing = (): void => {
		const view = currentView();
		routes.sync(view, flashOn, view ? source.getRouteMarks() : []);
		elements.setLevelCrossingArt(crossingArt(view, flashOn));
	};
	const sync = (): void => {
		const view = currentView();
		syncFlashing();
		track.setOverrides(operateArt(view));
		trains.sync(view);
	};

	const unsubView = source.subscribeView(sync);
	const unsubMode = source.subscribeMode(sync);
	const unsubMarks = source.subscribeRouteMarks(syncFlashing);
	const stopFlashing = every(FLASH_MS, () => {
		const view = source.getView();
		if (!view?.pendingRoute && !crossingsChanging(view)) return;
		flashOn = !flashOn;
		syncFlashing();
	});

	return () => {
		unsubView();
		unsubMode();
		unsubMarks();
		stopFlashing();
		track.setOverrides(new Map());
		elements.setLevelCrossingArt(new Map());
	};
}
