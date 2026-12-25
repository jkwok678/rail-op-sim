import type { Application, Container, Ticker } from "pixi.js";
import { type FramingViewport, uncoveredWidth } from "#/lib/viewportActions";
import type { WorldRect } from "#/lib/worldRect";
import type { PlacementViewport } from "./PlacementController";

export interface ViewportState {
	x: number;
	y: number;
	zoom: number;
}

import {
	DEFAULT_MAX_ZOOM,
	DEFAULT_MIN_ZOOM,
	ZOOM_FACTOR,
} from "#/lib/zoomConstants";
import { PAN_KEY_SPEED } from "./panConstants";
import { TouchGesture, type TouchMotion } from "./TouchGesture";

type ViewportSurface = Pick<Application, "canvas" | "screen" | "ticker">;

export interface ViewportControllerOptions {
	world: Container;
	app: ViewportSurface;
	onChange?: () => void;
	minZoom?: number;
	maxZoom?: number;
	/** why: false where a one-finger drag belongs to the tool instead of the map. */
	oneFingerPans?: () => boolean;
}

export class ViewportController implements PlacementViewport, FramingViewport {
	private world: Container;
	private app: ViewportSurface;
	private canvas: HTMLCanvasElement;
	private onChange: (() => void) | undefined;
	private minZoom: number;
	private maxZoom: number;
	private oneFingerPans: () => boolean;
	private readonly touch = new TouchGesture();

	private panning = false;
	private spaceHeld = false;
	private lastX = 0;
	private lastY = 0;

	private heldKeys = new Set<string>();

	private onPointerDown: (e: PointerEvent) => void;
	private onPointerMove: (e: PointerEvent) => void;
	private onPointerUp: (e: PointerEvent) => void;
	private onPointerCancel: (e: PointerEvent) => void;
	private onPointerLeave: (e: PointerEvent) => void;
	private onWheel: (e: WheelEvent) => void;
	private onKeyDown: (e: KeyboardEvent) => void;
	private onKeyUp: (e: KeyboardEvent) => void;
	private onBlur: () => void;
	private onTick: (ticker: Ticker) => void;

	constructor(opts: ViewportControllerOptions) {
		this.world = opts.world;
		this.app = opts.app;
		this.canvas = opts.app.canvas;
		this.onChange = opts.onChange;
		this.minZoom = opts.minZoom ?? DEFAULT_MIN_ZOOM;
		this.maxZoom = opts.maxZoom ?? DEFAULT_MAX_ZOOM;
		this.oneFingerPans = opts.oneFingerPans ?? (() => true);

		this.onPointerDown = this.handlePointerDown.bind(this);
		this.onPointerMove = this.handlePointerMove.bind(this);
		this.onPointerUp = this.handlePointerUp.bind(this);
		this.onPointerCancel = this.handlePointerUp.bind(this);
		this.onPointerLeave = this.handlePointerUp.bind(this);
		this.onWheel = this.handleWheel.bind(this);
		this.onKeyDown = this.handleKeyDown.bind(this);
		this.onKeyUp = this.handleKeyUp.bind(this);
		this.onBlur = this.releaseKeys.bind(this);
		this.onTick = this.handleTick.bind(this);
	}

	get state(): ViewportState {
		return {
			x: this.world.position.x,
			y: this.world.position.y,
			zoom: this.world.scale.x,
		};
	}

	get isPanning(): boolean {
		return this.panning;
	}

	get isTouchGesture(): boolean {
		return this.touch.taken;
	}

	attach(): void {
		this.canvas.addEventListener("pointerdown", this.onPointerDown);
		this.canvas.addEventListener("pointermove", this.onPointerMove);
		this.canvas.addEventListener("pointerup", this.onPointerUp);
		this.canvas.addEventListener("pointercancel", this.onPointerCancel);
		this.canvas.addEventListener("pointerleave", this.onPointerLeave);
		this.canvas.addEventListener("wheel", this.onWheel, { passive: false });
		window.addEventListener("keydown", this.onKeyDown);
		window.addEventListener("keyup", this.onKeyUp);
		window.addEventListener("blur", this.onBlur);
		this.app.ticker.add(this.onTick);
	}

	detach(): void {
		this.canvas.removeEventListener("pointerdown", this.onPointerDown);
		this.canvas.removeEventListener("pointermove", this.onPointerMove);
		this.canvas.removeEventListener("pointerup", this.onPointerUp);
		this.canvas.removeEventListener("pointercancel", this.onPointerCancel);
		this.canvas.removeEventListener("pointerleave", this.onPointerLeave);
		this.canvas.removeEventListener("wheel", this.onWheel);
		window.removeEventListener("keydown", this.onKeyDown);
		window.removeEventListener("keyup", this.onKeyUp);
		window.removeEventListener("blur", this.onBlur);
		this.app.ticker.remove(this.onTick);
		this.heldKeys.clear();
		this.touch.reset();
	}

	fitToView(extent = 5000, padding = 40): void {
		const availableWidth = this.app.screen.width - padding * 2;
		const availableHeight = this.app.screen.height - padding * 2;
		const worldWidth = extent * 2;
		const worldHeight = extent * 2;

		const zoom = Math.min(
			availableWidth / worldWidth,
			availableHeight / worldHeight,
		);
		const clampedZoom = Math.max(this.minZoom, Math.min(this.maxZoom, zoom));

		this.world.scale.set(clampedZoom);
		this.world.position.set(
			this.app.screen.width / 2,
			this.app.screen.height / 2,
		);

		this.notify();
	}

	zoomTo(zoom: number, screenX?: number, screenY?: number): void {
		const sx = screenX !== undefined ? screenX : this.app.screen.width / 2;
		const sy = screenY !== undefined ? screenY : this.app.screen.height / 2;
		const clamped = Math.max(this.minZoom, Math.min(this.maxZoom, zoom));
		this.applyZoom(clamped, sx, sy);
		this.notify();
	}

	/**
	 * why: measured from the canvas's container, not the renderer, because a
	 * mode change resizes the layout before the renderer catches up, and the
	 * framed railway must fit the space it will actually have.
	 */
	private uncoveredSize(): { width: number; height: number } {
		const box = this.canvas.parentElement?.getBoundingClientRect();
		const panel = document.querySelector("[data-side-panel]");
		const width = box?.width
			? uncoveredWidth(box, panel?.getBoundingClientRect().left)
			: this.app.screen.width;
		return { width, height: box?.height || this.app.screen.height };
	}

	frame(rect: WorldRect, padding: number): void {
		const { width, height } = this.uncoveredSize();
		const zoom = Math.min(
			(width - padding * 2) / Math.max(1, rect.right - rect.left),
			(height - padding * 2) / Math.max(1, rect.bottom - rect.top),
		);
		const scale = Math.max(this.minZoom, Math.min(this.maxZoom, zoom));
		this.world.scale.set(scale);
		this.world.position.set(
			width / 2 - ((rect.left + rect.right) / 2) * scale,
			height / 2 - ((rect.top + rect.bottom) / 2) * scale,
		);
		this.notify();
	}

	visibleRect(padding: number): WorldRect | null {
		const { width, height } = this.uncoveredSize();
		if (Math.min(width, height) <= padding * 2) return null;
		const { x, y, zoom } = this.state;
		return {
			left: (padding - x) / zoom,
			top: (padding - y) / zoom,
			right: (width - padding - x) / zoom,
			bottom: (height - padding - y) / zoom,
		};
	}

	centreOn(wx: number, wy: number): void {
		const scale = this.world.scale.x;
		this.world.position.set(
			this.app.screen.width / 2 - wx * scale,
			this.app.screen.height / 2 - wy * scale,
		);
		this.notify();
	}

	panBy(dx: number, dy: number): void {
		this.world.position.x += dx;
		this.world.position.y += dy;
		this.notify();
	}

	private notify(): void {
		this.onChange?.();
	}

	private handlePointerDown(e: PointerEvent): void {
		if (e.pointerType === "touch") {
			this.touch.down(e);
			return;
		}
		this.touch.endIfLifted();

		const shouldPan = e.button === 1 || (e.button === 0 && this.spaceHeld);

		if (shouldPan) {
			this.panning = true;
			this.lastX = e.clientX;
			this.lastY = e.clientY;
			this.canvas.setPointerCapture(e.pointerId);
			e.preventDefault();
		}
	}

	private handlePointerMove(e: PointerEvent): void {
		if (e.pointerType === "touch") {
			const motion = this.touch.move(e, this.oneFingerPans);
			if (motion) this.applyTouch(motion);
			return;
		}
		this.touch.endIfLifted();
		if (!this.panning) return;

		const dx = e.clientX - this.lastX;
		const dy = e.clientY - this.lastY;
		this.lastX = e.clientX;
		this.lastY = e.clientY;

		this.world.position.x += dx;
		this.world.position.y += dy;
		this.notify();
	}

	private applyTouch({ about, scale, dx, dy }: TouchMotion): void {
		if (scale !== 1) {
			const rect = this.canvas.getBoundingClientRect();
			const zoom = Math.max(
				this.minZoom,
				Math.min(this.maxZoom, this.world.scale.x * scale),
			);
			this.applyZoom(zoom, about.clientX - rect.left, about.clientY - rect.top);
		}
		this.panBy(dx, dy);
	}

	private handlePointerUp(e: PointerEvent): void {
		if (e.pointerType === "touch") {
			this.touch.lift(e.pointerId);
			return;
		}
		if (!this.panning) return;

		this.panning = false;
		// why: a cancelled pointer has already lost its capture, and releasing it again throws.
		if (this.canvas.hasPointerCapture(e.pointerId)) {
			this.canvas.releasePointerCapture(e.pointerId);
		}
		this.updateCursor();
	}

	private handleWheel(e: WheelEvent): void {
		e.preventDefault();

		const factor = e.deltaY < 0 ? ZOOM_FACTOR : 1 / ZOOM_FACTOR;
		const newZoom = Math.max(
			this.minZoom,
			Math.min(this.maxZoom, this.world.scale.x * factor),
		);
		this.applyZoom(newZoom, e.offsetX, e.offsetY);
		this.notify();
	}

	private applyZoom(newZoom: number, screenX: number, screenY: number): void {
		const oldZoom = this.world.scale.x;

		const worldX = (screenX - this.world.position.x) / oldZoom;
		const worldY = (screenY - this.world.position.y) / oldZoom;

		this.world.scale.set(newZoom);

		// why: the world point under the cursor must stay put when the scale changes.
		this.world.position.x = screenX - worldX * newZoom;
		this.world.position.y = screenY - worldY * newZoom;
	}

	private handleKeyDown(e: KeyboardEvent): void {
		// why: a menu or list that has moved with this key has already claimed it.
		if (e.defaultPrevented) return;
		// why: space and the arrows are typing keys, so a focused field keeps them.
		if (this.isTypingTarget(e.target)) return;

		if (e.code === "Space" && this.isPressedBySpace(e.target)) return;

		if (e.code === "Space" && !e.repeat) {
			e.preventDefault();
			this.spaceHeld = true;
			this.updateCursor();
			return;
		}

		// why: Alt, Ctrl and Meta arrows are editor chords, timetable reorder among them, and must not also scroll the map.
		if (this.isArrowKey(e.code) && !e.altKey && !e.ctrlKey && !e.metaKey) {
			e.preventDefault();
			this.heldKeys.add(e.code);
		}
	}

	private handleKeyUp(e: KeyboardEvent): void {
		if (e.code === "Space") {
			this.spaceHeld = false;
			this.updateCursor();
		}

		this.heldKeys.delete(e.code);
	}

	/** why: a key let go in another window sends no keyup here, and the map would go on moving by itself. */
	private releaseKeys(): void {
		this.heldKeys.clear();
		this.spaceHeld = false;
		this.updateCursor();
	}

	/** why: a button keeps the focus after a click, where Space should still drag the map. One reached with Tab must be pressed by it. */
	private isPressedBySpace(target: EventTarget | null): boolean {
		return (
			target instanceof HTMLElement &&
			target.matches(
				"button:focus-visible, a:focus-visible, [role]:focus-visible",
			)
		);
	}

	private isArrowKey(code: string): boolean {
		return (
			code === "ArrowLeft" ||
			code === "ArrowRight" ||
			code === "ArrowUp" ||
			code === "ArrowDown"
		);
	}

	private isTypingTarget(target: EventTarget | null): boolean {
		if (!(target instanceof HTMLElement)) return false;
		const tag = target.tagName;
		return (
			tag === "INPUT" ||
			tag === "TEXTAREA" ||
			tag === "SELECT" ||
			target.isContentEditable
		);
	}

	private handleTick(ticker: Ticker): void {
		if (this.heldKeys.size === 0) return;

		const step = PAN_KEY_SPEED * ticker.deltaTime;
		let dx = 0;
		let dy = 0;

		// why: an arrow reveals content in its direction, so the world shifts the other way.
		if (this.heldKeys.has("ArrowLeft")) dx += step;
		if (this.heldKeys.has("ArrowRight")) dx -= step;
		if (this.heldKeys.has("ArrowUp")) dy += step;
		if (this.heldKeys.has("ArrowDown")) dy -= step;

		if (dx !== 0 || dy !== 0) {
			this.panBy(dx, dy);
		}
	}

	private updateCursor(): void {
		if (this.panning) {
			this.canvas.style.cursor = "grabbing";
		} else if (this.spaceHeld) {
			this.canvas.style.cursor = "grab";
		} else {
			this.canvas.style.cursor = "";
		}
	}
}

/** why: a ref's `.current` is invisible to fallow, so the slider zooms through a typed call. */
export function zoomViewport(
	viewport: ViewportController,
	zoom: number,
	screenX?: number,
	screenY?: number,
): void {
	viewport.zoomTo(zoom, screenX, screenY);
}
