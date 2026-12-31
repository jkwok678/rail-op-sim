type Art = ReadonlyMap<string, string>;

export interface ArtStore {
	/** why: null until the art has loaded, which a preview shows as a blank tile. */
	current(): Art | null;
	subscribe(onLoaded: () => void): () => void;
}

export function createArtStore(load: () => Promise<Art>): ArtStore {
	let art: Art | null = null;
	let loading = false;
	const listeners = new Set<() => void>();

	const start = (): void => {
		if (art || loading) return;
		loading = true;
		load()
			.then((loaded) => {
				art = loaded;
				for (const listener of listeners) listener();
			})
			// why: the tiles stay blank, and the next one shown tries again.
			.catch(() => {})
			.finally(() => {
				loading = false;
			});
	};

	return {
		current: () => art,
		subscribe(onLoaded) {
			listeners.add(onLoaded);
			start();
			return () => {
				listeners.delete(onLoaded);
			};
		},
	};
}

/** why: the art is imported on demand so the page itself does not wait for it. */
export const trackArt = createArtStore(async () => {
	const { art } = await import("#/assets/art");
	return art;
});

// why: started as soon as the page's code runs, so the art is there before the palette is first opened.
if (typeof window !== "undefined") trackArt.subscribe(() => {});
