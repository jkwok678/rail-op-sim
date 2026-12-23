import {
	type Cell,
	changeCheck,
	type SimView,
	type TrainView,
} from "@rail-op-sim/shared";
import type { Container, Ticker } from "pixi.js";
import { crossingArt, crossingsFlashing, operateArt } from "#/lib/operateArt";
import { every } from "#/lib/timers";
import { ZOOMED_OUT } from "#/lib/zoomConstants";
import type { ElementLayer } from "#/renderer/layers/ElementLayer";
import { createRouteLayer } from "#/renderer/layers/RouteLayer";
import type { TrackLayer } from "#/renderer/layers/TrackLayer";
import { createTrainLayer } from "#/renderer/layers/TrainLayer";
import { createTrainMotion } from "#/renderer/trainMotion";

const FLASH_MS = 250;

/** why: passed in so the renderer stays decoupled from application stores. */
export interface OperateLayersSource {
	isOperateMode(): boolean;
	getView(): SimView | null;
	subscribeMode(onChange: () => void): () => void;
	subscribeView(onChange: () => void): () => void;
	longServiceRefsShown(): boolean;
	subscribeLongServiceRefs(onChange: () => void): () => void;
	getRouteMarks(): readonly Cell[];
	subscribeRouteMarks(onChange: () => void): () => void;
}

export function attachOperateLayers(
	world: Container,
	track: Pick<TrackLayer, "setOverrides">,
	elements: Pick<ElementLayer, "setLevelCrossingArt">,
	ticker: Pick<Ticker, "add" | "remove">,
	source: OperateLayersSource,
): () => void {
	const routes = createRouteLayer();
	const trains = createTrainLayer();
	const motion = createTrainMotion();
	// why: routes are added first so trains draw over them.
	world.addChild(routes.container, trains.container);

	let flashOn = true;
	const currentView = () => (source.isOperateMode() ? source.getView() : null);

	const trackChanged = changeCheck();
	const crossingsChanged = changeCheck();
	const routesChanged = changeCheck();
	const lockedRoutesChanged = changeCheck();
	const pendingRouteChanged = changeCheck();

	const drawTrains = (moved: readonly TrainView[] | null): void => {
		if (moved) trains.draw(moved);
	};
	const onTick = ({ elapsedMS }: Ticker): void =>
		drawTrains(motion.advance(elapsedMS));

	const syncFlashing = (): void => {
		const view = currentView();
		routes.showPendingRoute(flashOn);
		if (crossingsChanged([view?.levelCrossings, flashOn])) {
			const zoomedOut = world.scale.x <= ZOOMED_OUT;
			elements.setLevelCrossingArt(crossingArt(view, flashOn, zoomedOut));
		}
	};
	const syncView = (): void => {
		const view = currentView();
		syncFlashing();
		if (routesChanged([view?.routes])) {
			routes.drawSetRoutes(view?.routes ?? []);
		}
		if (lockedRoutesChanged([view?.lockedRoutes])) {
			routes.drawLockedRoutes(view?.lockedRoutes ?? []);
		}
		if (pendingRouteChanged([view?.pendingRoute])) {
			routes.drawPendingRoute(view?.pendingRoute ?? null);
		}
		if (trackChanged([view?.signals, view?.points])) {
			track.setOverrides(operateArt(view));
		}
		drawTrains(motion.show(view));
	};
	const syncMarks = (): void => {
		routes.drawMarks(currentView() ? source.getRouteMarks() : []);
	};
	const syncLongRefs = (): void =>
		trains.showLongRefs(source.longServiceRefsShown());
	const syncMode = (): void => {
		syncView();
		syncMarks();
	};

	syncLongRefs();
	ticker.add(onTick);
	const unsubView = source.subscribeView(syncView);
	const unsubMode = source.subscribeMode(syncMode);
	const unsubMarks = source.subscribeRouteMarks(syncMarks);
	const unsubLongRefs = source.subscribeLongServiceRefs(syncLongRefs);
	const stopFlashing = every(FLASH_MS, () => {
		const view = source.getView();
		if (!view?.pendingRoute && !crossingsFlashing(view)) return;
		flashOn = !flashOn;
		syncFlashing();
	});

	return () => {
		ticker.remove(onTick);
		unsubView();
		unsubMode();
		unsubMarks();
		unsubLongRefs();
		stopFlashing();
		track.setOverrides(new Map());
		elements.setLevelCrossingArt(new Map());
	};
}
