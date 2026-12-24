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
import { createFailureLayer } from "#/renderer/layers/FailureLayer";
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
	isDark(): boolean;
	subscribeDark(onChange: () => void): () => void;
}

/** why: a failure counts at any zoom, so it changes between steady and flashing soon after a zoom. */
const isFlashing = (view: SimView | null): boolean =>
	view !== null &&
	(view.pendingRoute !== null ||
		view.failures.length > 0 ||
		crossingsFlashing(view));

export function attachOperateLayers(
	world: Container,
	track: Pick<TrackLayer, "setOverrides">,
	elements: Pick<ElementLayer, "setLevelCrossingArt">,
	ticker: Pick<Ticker, "add" | "remove">,
	source: OperateLayersSource,
): () => void {
	const routes = createRouteLayer();
	const failures = createFailureLayer();
	const trains = createTrainLayer();
	const motion = createTrainMotion();
	// why: routes and failures are added first so trains draw over them.
	world.addChild(routes.container, failures.container, trains.container);

	let flashOn = true;
	const currentView = () => (source.isOperateMode() ? source.getView() : null);

	const trackChanged = changeCheck();
	const crossingsChanged = changeCheck();
	const routesChanged = changeCheck();
	const lockedRoutesChanged = changeCheck();
	const pendingRouteChanged = changeCheck();
	const failuresChanged = changeCheck();

	const drawTrains = (moved: readonly TrainView[] | null): void => {
		if (moved) trains.draw(moved);
	};
	const onTick = ({ elapsedMS }: Ticker): void =>
		drawTrains(motion.advance(elapsedMS));

	const syncFlashing = (): void => {
		const view = currentView();
		const zoomedOut = world.scale.x <= ZOOMED_OUT;
		routes.showPendingRoute(flashOn);
		failures.show(zoomedOut, flashOn);
		if (crossingsChanged([view?.levelCrossings, flashOn])) {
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
		if (failuresChanged([view?.failures])) {
			failures.draw(view?.failures ?? []);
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
	const syncDark = (): void => failures.setDark(source.isDark());
	const syncMode = (): void => {
		syncView();
		syncMarks();
	};

	syncLongRefs();
	syncDark();
	ticker.add(onTick);
	const unsubView = source.subscribeView(syncView);
	const unsubMode = source.subscribeMode(syncMode);
	const unsubMarks = source.subscribeRouteMarks(syncMarks);
	const unsubLongRefs = source.subscribeLongServiceRefs(syncLongRefs);
	const unsubDark = source.subscribeDark(syncDark);
	const stopFlashing = every(FLASH_MS, () => {
		const view = source.getView();
		if (!isFlashing(view)) return;
		flashOn = !flashOn;
		syncFlashing();
	});

	return () => {
		ticker.remove(onTick);
		unsubView();
		unsubMode();
		unsubMarks();
		unsubLongRefs();
		unsubDark();
		stopFlashing();
		track.setOverrides(new Map());
		elements.setLevelCrossingArt(new Map());
	};
}
