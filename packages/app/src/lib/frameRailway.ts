import { placement } from "#/editor/placement";
import { after } from "#/lib/timers";
import { fitToView, goHome } from "#/lib/viewportActions";

/**
 * why: after the mode change has laid out its side panel, so the railway is
 * framed in the space left for it rather than under the panel.
 */
export function frameRailway(): void {
	after(0, () => fitToView(placement.current));
}

/** why: for a railway just opened. A resumed session keeps the whole railway in view. */
export function showHome(): void {
	after(0, () => goHome(placement.current));
}
