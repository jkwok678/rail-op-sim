import { vi } from "vitest";

class StubResizeObserver implements ResizeObserver {
	observe() {}
	unobserve() {}
	disconnect() {}
}

class StubMediaQueryList implements MediaQueryList {
	readonly matches = false;
	readonly media: string;
	onchange: MediaQueryList["onchange"] = null;

	constructor(media: string) {
		this.media = media;
	}

	addListener() {}
	removeListener() {}
	addEventListener() {}
	removeEventListener() {}
	dispatchEvent(): boolean {
		return false;
	}
}

function matchMedia(query: string): MediaQueryList {
	return new StubMediaQueryList(query);
}

export function installBrowserStubs(): void {
	vi.stubGlobal("ResizeObserver", StubResizeObserver);
	vi.stubGlobal("matchMedia", matchMedia);
}
