// @vitest-environment jsdom
import { createTrackData, SignalAspect, SignalType } from "@rail-op-sim/shared";
import { act, cleanup, render, screen } from "@testing-library/react";
import { Container, Sprite, Ticker } from "pixi.js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { placement } from "#/editor/placement";
// Loaded up front: the hook imports it on demand, which is slow on a busy machine.
import "#/editor/scene";
import { usePixiApp } from "#/hooks/usePixiApp";
import { useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import {
	defined,
	expectInstance,
	simView,
} from "../../lib/__tests__/test-helpers";

const stage = vi.hoisted(
	(): {
		current: Container | null;
		canvas: HTMLCanvasElement | null;
	} => ({ current: null, canvas: null }),
);

// jsdom has no 2D context, so each canvas carries the markup it would have drawn.
vi.mock("#/lib/svgToCanvas", () => ({
	svgToCanvas: (svg: string) => {
		const canvas = document.createElement("canvas");
		canvas.dataset.svg = svg;
		return canvas;
	},
}));
vi.mock("#/editor/PixiApp", () => ({
	createPixiApp: async () => {
		stage.current = new Container();
		stage.canvas = document.createElement("canvas");
		return {
			canvas: stage.canvas,
			stage: stage.current,
			screen: { width: 800, height: 600 },
			renderer: { resize() {} },
			ticker: new Ticker(),
			destroy() {},
		};
	},
}));

function Canvas() {
	const { containerRef, status } = usePixiApp();
	return (
		<div ref={containerRef} data-testid="host">
			{status}
		</div>
	);
}

/** Whether a signal on a level track is drawn above it. */
function showsAboveTrack(sprite: unknown): boolean {
	const { resource } = expectInstance(sprite, Sprite).texture.source;
	const { svg } = expectInstance(resource, HTMLCanvasElement).dataset;
	return defined(svg, "markup").includes(' y="0"');
}

function isAboveTrack(label: string): boolean {
	return showsAboveTrack(stage.current?.getChildByLabel(label, true));
}

beforeEach(async () => {
	for (const name of ["--sea-ink", "--lagoon"]) {
		document.documentElement.style.setProperty(name, "#336699");
	}
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			disconnect() {}
		},
	);
	render(<Canvas />);
	await screen.findByText("ready");
	const { map } = defined(placement.current, "placement");
	map.addTrack(
		createTrackData("signal", SignalType.SIGNALLEFT, {
			aspect: SignalAspect.FOUR_ASPECT,
		}),
		0,
		0,
	);
});

afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
	useEditorStore.setState(useEditorStore.getInitialState(), true);
	useModeStore.setState(useModeStore.getInitialState(), true);
	useOperateStore.setState(useOperateStore.getInitialState(), true);
});

const toggle = () =>
	act(() => useEditorStore.getState().toggleSignalsOnRight());

it("redraws an open map's signals as soon as the setting changes", () => {
	toggle();
	expect(isAboveTrack("track-0,0")).toBe(true);
	toggle();
	expect(isAboveTrack("track-0,0")).toBe(false);
});

it("redraws the signals of a running railway too", () => {
	const signal = {
		gx: 0,
		gy: 0,
		subtype: SignalType.SIGNALLEFT,
		aspect: 3,
		aspects: SignalAspect.FOUR_ASPECT,
		callingOn: false,
		failed: false,
	};
	act(() => {
		useModeStore.setState({ mode: "operate" });
		useOperateStore.setState({ view: simView({ signals: [signal] }) });
	});
	expect(isAboveTrack("track-override-0,0")).toBe(false);
	toggle();
	expect(isAboveTrack("track-override-0,0")).toBe(true);
});

it("redraws the Add tool's ghost", () => {
	act(() =>
		useEditorStore.setState({
			tool: "add",
			selectedKind: "signal",
			selectedSubtype: SignalType.SIGNALLEFT,
		}),
	);
	const ghost = defined(placement.current, "placement").ghost;
	expect(showsAboveTrack(ghost.children[0])).toBe(false);
	toggle();
	expect(showsAboveTrack(ghost.children[0])).toBe(true);
});

/** Where a finger dragged across the canvas leaves the map, from where it was. */
function fingerDrag(): number {
	const canvas = defined(stage.canvas, "canvas");
	const world = defined(stage.current?.getChildByLabel("world"), "world");
	const from = world.position.x;
	const touch = { pointerType: "touch", pointerId: 1, isPrimary: true };
	for (const [type, clientX] of [
		["pointerdown", 100],
		["pointermove", 200],
		["pointerup", 200],
	] as const) {
		canvas.dispatchEvent(new PointerEvent(type, { ...touch, clientX }));
	}
	return world.position.x - from;
}

it("keeps a finger on the canvas from scrolling the page", () => {
	expect(stage.canvas?.style.touchAction).toBe("none");
});

it("moves the map with one finger, except where Select draws with it", () => {
	act(() => useEditorStore.setState({ tool: "select" }));
	expect(fingerDrag()).toBe(0);
	act(() => useEditorStore.setState({ tool: "add" }));
	expect(fingerDrag()).toBe(100);
	act(() => {
		useEditorStore.setState({ tool: "select" });
		useModeStore.setState({ mode: "operate" });
	});
	expect(fingerDrag()).toBe(100);
});
