export function scrollNearest(node: HTMLElement | null): void {
	node?.scrollIntoView?.({ block: "nearest" });
}
