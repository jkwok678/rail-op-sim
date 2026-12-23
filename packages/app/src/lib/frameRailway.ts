import { placement } from "#/editor/placement";
import { after } from "#/lib/timers";
import { fitToView } from "#/lib/viewportActions";

/**
 * why: after the mode change has laid out its side panel, so the railway is
 * framed in the space left for it rather than under the panel.
 */
export function frameRailway(): void {
	after(0, () => fitToView(placement.current));
}
