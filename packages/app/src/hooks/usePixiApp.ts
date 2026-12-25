import type { Application } from "pixi.js";
import { useEffect, useRef, useState } from "react";
import { guardTicker } from "#/editor/guardTicker";
import type { PlacementController } from "#/editor/PlacementController";
import { mapRenderer } from "#/editor/placement";
import { ViewportController } from "#/editor/ViewportController";
import { debugLog } from "#/lib/debugLogger";
import { longServiceRefsShown } from "#/lib/displaySettings";
import { CELL_SIZE } from "#/lib/grid";
import { buildThemeColorMap, normalizeCssColor } from "#/lib/svgColors";
import { FIT_EXTENT, FIT_PADDING } from "#/lib/viewportActions";
import { useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { useWelcomeStore } from "#/store/welcome-store";

/** why: `error` means PixiJS could not start, distinct from a later frame crash. */
export type CanvasStatus = "loading" | "ready" | "error";

export interface UsePixiAppReturn {
	status: CanvasStatus;
	error: string | null;
	containerRef: React.RefObject<HTMLDivElement | null>;
	appRef: React.MutableRefObject<Application | null>;
	viewportRef: React.MutableRefObject<ViewportController | null>;
	placementRef: React.MutableRefObject<PlacementController | null>;
}

const themeKey = (): string =>
	document.documentElement.classList.contains("dark") ? "dark" : "light";

function observeTheme(onChange: () => void): () => void {
	const observer = new MutationObserver(onChange);
	observer.observe(document.documentElement, {
		attributes: true,
		attributeFilter: ["class"],
	});
	return () => observer.disconnect();
}

const cssVar = (name: string): string =>
	getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const loadScene = () => import("#/editor/scene");

// why: started as soon as the page's code runs, so the canvas downloads while React starts. The effect reports a failure.
if (typeof window !== "undefined") void loadScene().catch(() => {});

type SceneModule = Awaited<ReturnType<typeof loadScene>>;
type TextureCache = ReturnType<SceneModule["createTextureCache"]>;

interface CanvasSession {
	app: Application;
	viewport: ViewportController;
	placement: PlacementController;
	dispose: () => void;
}

function createSceneLayers(
	scene: SceneModule,
	world: InstanceType<SceneModule["Container"]>,
	ticker: Application["ticker"],
	getColors: () => { gridColor: string; axisColor: string },
) {
	const ground = scene.createGroundLayer({
		gridColor: () => getColors().gridColor,
		axisColor: () => getColors().axisColor,
		gridAlpha: 0.2,
		fixedSpacing: CELL_SIZE,
		showAxes: false,
	});
	ground.container.visible = useEditorStore.getState().showGrid;

	// why: created before the colour layer, which tints through this cache.
	const textures: TextureCache = scene.createTextureCache(
		themeKey(),
		buildThemeColorMap(),
		useEditorStore.getState().signalsOnRight,
	);
	const trackLayer = scene.createTrackLayer(textures);
	const trackColorLayer = scene.createTrackColorLayer(trackLayer);
	const heatmapLayer = scene.createHeatmapLayer();
	const elementLayer = scene.createElementLayer(textures);
	const textLayer = scene.createTextLayer(() =>
		// why: Pixi v8 cannot parse the oklch() values shadcn ships.
		normalizeCssColor("var(--foreground)"),
	);
	const pictureLayer = scene.createPictureLayer();
	const linkHighlightLayer = scene.createLinkHighlightLayer(textures);
	const directionLayer = scene.createDirectionLayer();
	directionLayer.container.visible = useEditorStore.getState().showDirections;

	world.addChild(
		ground.container,
		pictureLayer.container,
		trackColorLayer.container,
		elementLayer.underlay,
		trackLayer.container,
		heatmapLayer.container,
		elementLayer.container,
		textLayer.container,
		linkHighlightLayer.container,
		directionLayer.container,
		linkHighlightLayer.selection,
	);
	const stopOperate = scene.attachOperateLayers(
		world,
		trackLayer,
		elementLayer,
		ticker,
		{
			isOperateMode: () => useModeStore.getState().mode === "operate",
			getView: () => useOperateStore.getState().view,
			subscribeMode: (onChange) =>
				useModeStore.subscribe((state, prev) => {
					if (state.mode !== prev.mode) onChange();
				}),
			subscribeView: (onChange) =>
				useOperateStore.subscribe((state, prev) => {
					if (state.view !== prev.view) onChange();
				}),
			longServiceRefsShown: () =>
				longServiceRefsShown(useEditorStore.getState()),
			subscribeLongServiceRefs: (onChange) =>
				useEditorStore.subscribe((state, prev) => {
					if (longServiceRefsShown(state) !== longServiceRefsShown(prev)) {
						onChange();
					}
				}),
			getRouteMarks: () => {
				const { routeStart, routeVia } = useOperateStore.getState();
				return routeStart ? [routeStart, ...routeVia] : [];
			},
			subscribeRouteMarks: (onChange) =>
				useOperateStore.subscribe((state, prev) => {
					if (
						state.routeStart !== prev.routeStart ||
						state.routeVia !== prev.routeVia
					) {
						onChange();
					}
				}),
			isDark: () => themeKey() === "dark",
			subscribeDark: observeTheme,
		},
	);
	return {
		ground,
		textures,
		trackLayer,
		trackColorLayer,
		heatmapLayer,
		elementLayer,
		textLayer,
		pictureLayer,
		linkHighlightLayer,
		directionLayer,
		stopOperate,
	};
}

function assembleScene(
	scene: SceneModule,
	app: Application,
	container: HTMLDivElement,
): CanvasSession {
	const cleanups: (() => void)[] = [() => app.destroy(true)];
	const dispose = () => {
		for (let i = cleanups.length - 1; i >= 0; i--) {
			cleanups[i]?.();
		}
	};

	try {
		const world = new scene.Container();
		world.label = "world";
		// why: getComputedStyle on every pan or zoom frame would stall the ticker.
		const colors = {
			gridColor: cssVar("--sea-ink"),
			axisColor: cssVar("--lagoon"),
		};
		const layers = createSceneLayers(scene, world, app.ticker, () => colors);
		cleanups.push(
			() => layers.textures.destroy(),
			() => layers.pictureLayer.destroy(),
			() => layers.stopOperate(),
		);
		app.stage.addChild(world);
		debugLog(
			"pixi",
			`scene graph assembled — world children: ${world.children.map((c) => c.label).join(", ")}`,
		);

		const redrawGrid = () => {
			layers.ground.redraw(world.scale.x, app.screen.width, app.screen.height);
			useEditorStore.getState().setZoom(world.scale.x);
		};

		Object.assign(app.canvas.style, {
			display: "block",
			width: "100%",
			height: "100%",
			// why: without this the browser takes a finger drag or pinch for scrolling or zooming the page.
			touchAction: "none",
		});
		container.appendChild(app.canvas);

		const viewport = new ViewportController({
			world,
			app,
			onChange: redrawGrid,
			// why: in railway mode a finger with Select draws an area, as the mouse does.
			oneFingerPans: () =>
				useModeStore.getState().mode !== "railway" ||
				useEditorStore.getState().tool !== "select",
		});
		viewport.attach();
		cleanups.push(() => viewport.detach());
		// why: a tile-scale start keeps the origin centred, with cells about one cell on screen.
		viewport.fitToView(FIT_EXTENT, FIT_PADDING);
		const { x, y, zoom } = viewport.state;
		debugLog(
			"pixi",
			`viewport attached — fitToView(${FIT_EXTENT},${FIT_PADDING}), worldPos=(${x.toFixed(1)},${y.toFixed(1)}) worldScale=(${zoom.toFixed(3)},${zoom.toFixed(3)})`,
		);
		redrawGrid();

		const placement = new scene.PlacementController({
			app,
			world,
			trackLayer: layers.trackLayer,
			elementLayer: layers.elementLayer,
			textLayer: layers.textLayer,
			pictureLayer: layers.pictureLayer,
			linkHighlightLayer: layers.linkHighlightLayer,
			trackColorLayer: layers.trackColorLayer,
			heatmapLayer: layers.heatmapLayer,
			directionLayer: layers.directionLayer,
			textures: layers.textures,
			viewport,
		});
		world.addChild(placement.ghost);
		placement.attach();
		cleanups.push(() => placement.detach());
		mapRenderer.current = app.renderer;
		cleanups.push(() => {
			mapRenderer.current = null;
		});

		const syncAllLayers = () => {
			layers.trackLayer.sync(placement.map);
			layers.trackColorLayer.sync(placement.map);
			layers.elementLayer.sync(placement.map);
			layers.textLayer.sync(placement.map);
			layers.pictureLayer.sync(placement.map);
			layers.directionLayer.sync(placement.map);
			placement.refreshGhost();
		};

		const redrawArt = () => {
			layers.trackLayer.clear();
			layers.elementLayer.clear();
			layers.textLayer.clear();
			syncAllLayers();
			layers.linkHighlightLayer.redrawSectionRoute();
		};

		const stopObservers = attachCanvasObservers({
			app,
			container,
			redrawGrid,
			onThemeChange: () => {
				colors.gridColor = cssVar("--sea-ink");
				colors.axisColor = cssVar("--lagoon");
				layers.textures.setTheme(themeKey(), buildThemeColorMap());
				redrawArt();
				redrawGrid();
			},
			onGridVisibilityChange: (visible) => {
				layers.ground.container.visible = visible;
			},
			onSignalSideChange: (onRight) => {
				layers.textures.setSignalsOnRight(onRight);
				redrawArt();
			},
		});
		cleanups.push(stopObservers);

		return { app, viewport, placement, dispose };
	} catch (err) {
		dispose();
		throw err;
	}
}

function attachCanvasObservers({
	app,
	container,
	redrawGrid,
	onThemeChange,
	onGridVisibilityChange,
	onSignalSideChange,
}: {
	app: Application;
	container: HTMLDivElement;
	redrawGrid: () => void;
	onThemeChange: () => void;
	onGridVisibilityChange: (visible: boolean) => void;
	onSignalSideChange: (onRight: boolean) => void;
}): () => void {
	const stopTheme = observeTheme(onThemeChange);

	const unsubDisplay = useEditorStore.subscribe((state, prev) => {
		if (state.showGrid !== prev.showGrid) {
			onGridVisibilityChange(state.showGrid);
		}
		if (state.signalsOnRight !== prev.signalsOnRight) {
			onSignalSideChange(state.signalsOnRight);
		}
	});

	const observer = new ResizeObserver((entries) => {
		const entry = entries[0];
		if (!entry) return;
		const { width: w, height: h } = entry.contentRect;
		app.renderer.resize(Math.max(1, Math.floor(w)), Math.max(1, Math.floor(h)));
		redrawGrid();
	});
	observer.observe(container);

	return () => {
		observer.disconnect();
		stopTheme();
		unsubDisplay();
	};
}

/** why: the scene is imported dynamically, so the server never runs browser-only code and the page is usable before Pixi arrives. */
export function usePixiApp(): UsePixiAppReturn {
	const containerRef = useRef<HTMLDivElement | null>(null);
	const appRef = useRef<Application | null>(null);
	const viewportRef = useRef<ViewportController | null>(null);
	const placementRef = useRef<PlacementController | null>(null);
	const [status, setStatus] = useState<CanvasStatus>("loading");
	const [error, setError] = useState<string | null>(null);
	/**
	 * why: a function that throws, so a frame crash is rethrown during render
	 * where the canvas error boundary can catch it.
	 */
	const [, setCrash] = useState<null>(null);

	useEffect(() => {
		let destroyed = false;
		let session: CanvasSession | null = null;
		const container = containerRef.current;
		if (!container) return;

		const init = async () => {
			const scene = await loadScene();
			if (destroyed) return;
			const app = await scene.createPixiApp({
				width: container.clientWidth || 800,
				height: container.clientHeight || 600,
			});
			if (destroyed) {
				app.destroy(true);
				return;
			}
			// why: a frame error would otherwise freeze the canvas with no message.
			guardTicker(app.ticker, (crash) => {
				if (destroyed) return;
				console.error("The canvas crashed while drawing", crash);
				setCrash(() => {
					throw crash;
				});
			});
			session = assembleScene(scene, app, container);
			appRef.current = session.app;
			viewportRef.current = session.viewport;
			placementRef.current = session.placement;
			setStatus("ready");
			debugLog("pixi", "init complete — ready for interaction");
		};

		init().catch((reason: unknown) => {
			if (destroyed) return;
			console.error("The canvas failed to start", reason);
			setError(reason instanceof Error ? reason.message : String(reason));
			setStatus("error");
			// why: none of the welcome choices can work without the canvas, so its error is shown instead.
			useWelcomeStore.getState().close();
		});

		return () => {
			debugLog("pixi", "cleanup — destroying");
			destroyed = true;
			session?.dispose();
			appRef.current = null;
			viewportRef.current = null;
			placementRef.current = null;
		};
	}, []);

	return { containerRef, appRef, viewportRef, placementRef, status, error };
}
