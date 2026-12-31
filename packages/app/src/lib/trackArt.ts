type Art = ReadonlyMap<string, string>;

let art: Art | null = null;
const waiting = new Set<() => void>();

async function loadArt(): Promise<void> {
	({ art } = await import("#/assets/art"));
	for (const onLoaded of waiting) onLoaded();
}

// why: started as soon as the page's code runs, so the art is there before the palette is first opened, but the page does not wait for it. The canvas needs the same file and reports a failure.
if (typeof window !== "undefined") void loadArt().catch(() => {});

export const trackArt = {
	/** why: null until the art has loaded, which a preview shows as a blank tile. */
	current: (): Art | null => art,
	subscribe(onLoaded: () => void): () => void {
		waiting.add(onLoaded);
		return () => {
			waiting.delete(onLoaded);
		};
	},
};
