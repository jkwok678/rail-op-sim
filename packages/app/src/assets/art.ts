const files = import.meta.glob<string>("./graphics/*.svg", {
	query: "?raw",
	import: "default",
	eager: true,
});

/** why: one hashed file the browser keeps, rather than a request per tile. Keyed by filename. */
export const art: ReadonlyMap<string, string> = new Map(
	Object.entries(files).map(([path, svg]) => [
		path.slice(path.lastIndexOf("/") + 1),
		svg,
	]),
);
