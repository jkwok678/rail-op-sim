// @vitest-environment jsdom
import { Container, Ticker } from "pixi.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ViewportController } from "#/editor/ViewportController";

describe("ViewportController input", () => {
	let canvas: HTMLCanvasElement;
	let world: Container;
	let viewport: ViewportController;
	let tick: () => void;

	const press = (code: string, target: EventTarget = document.body) => {
		const event = new KeyboardEvent("keydown", {
			code,
			bubbles: true,
			cancelable: true,
		});
		target.dispatchEvent(event);
		return event;
	};
	const add = <K extends keyof HTMLElementTagNameMap>(tag: K) => {
		const element = document.createElement(tag);
		document.body.append(element);
		return element;
	};

	beforeEach(() => {
		canvas = add("canvas");
		world = new Container();
		const ticker = new Ticker();
		ticker.autoStart = false;
		const app = Object.assign(Object.create(null), {
			canvas,
			screen: { width: 100, height: 100 },
			ticker,
		});
		viewport = new ViewportController({ world, app });
		viewport.attach();
		let now = 0;
		tick = () => {
			now += 16;
			ticker.update(now);
		};
	});

	afterEach(() => {
		viewport.detach();
		document.body.replaceChildren();
		vi.restoreAllMocks();
	});

	it("stops moving when the window loses the focus with a key held", () => {
		press("ArrowRight");
		press("Space");
		tick();
		const { x } = world.position;
		expect(x).toBeLessThan(0);
		expect(canvas.style.cursor).toBe("grab");
		window.dispatchEvent(new Event("blur"));
		tick();
		expect(world.position.x).toBe(x);
		expect(canvas.style.cursor).toBe("");
	});

	it("leaves Space to a button reached with the keyboard, but not to one clicked", () => {
		const button = add("button");
		button.focus();
		const matches = vi.spyOn(button, "matches").mockReturnValue(true);
		expect(press("Space", button).defaultPrevented).toBe(false);
		matches.mockReturnValue(false);
		expect(press("Space", button).defaultPrevented).toBe(true);
	});

	it("leaves the arrows to a list, and to a menu that has used them", () => {
		expect(press("ArrowDown", add("select")).defaultPrevented).toBe(false);
		const menu = add("div");
		menu.addEventListener("keydown", (e) => e.preventDefault());
		press("ArrowDown", menu);
		tick();
		expect(world.position.y).toBe(0);
	});

	it("does not release a capture the browser has already taken back", () => {
		canvas.setPointerCapture = vi.fn();
		canvas.hasPointerCapture = () => false;
		canvas.releasePointerCapture = vi.fn();
		canvas.dispatchEvent(new MouseEvent("pointerdown", { button: 1 }));
		expect(viewport.isPanning).toBe(true);
		canvas.dispatchEvent(new Event("pointercancel"));
		expect(viewport.isPanning).toBe(false);
		expect(canvas.releasePointerCapture).not.toHaveBeenCalled();
	});
});
