import { mapRenderer, placement } from "#/editor/placement";
import { downloadBlob, isSaveProblem, saveProblem } from "#/lib/documentFile";
import { fileStamp } from "#/lib/fileStamp";
import { MAP_FILE_STEM } from "#/lib/mapFile";
import type { MapImageContent } from "#/renderer/mapImage";
import { useModeStore } from "#/store/mode-store";
import { useOperateStore } from "#/store/operate-store";
import { useTimetableStore } from "#/store/timetable-store";

export type MapImageKind = MapImageContent["kind"];

export const mapImageFileName = (at: Date): string =>
	`${MAP_FILE_STEM} ${fileStamp(at)}.png`;

/** why: loaded on first use, as few sessions ever save an image. */
async function loadMapImage() {
	try {
		return await import("#/renderer/mapImage");
	} catch (cause) {
		throw new Error(
			"The part of the app that makes images could not be loaded. Check your connection, or reload the page.",
			{ cause },
		);
	}
}

function contentFor(kind: MapImageKind): MapImageContent {
	if (kind !== "operating") return { kind };
	const { view } = useOperateStore.getState();
	if (!view) throw new Error("The simulation is not running.");
	return { kind, view };
}

/** why: a canvas the browser found too big gives no picture, and no reason either. */
const encodePng = (canvas: HTMLCanvasElement): Promise<Blob> =>
	new Promise((resolve, reject) => {
		canvas.toBlob((blob) => {
			if (blob) resolve(blob);
			else reject(new Error("The browser could not make the image."));
		}, "image/png");
	});

async function makeImage(kind: MapImageKind): Promise<Blob> {
	const { drawMapImage } = await loadMapImage();
	// why: read after the wait, so the map, the view and the renderer are all of the same moment.
	const controller = placement.current;
	const renderer = mapRenderer.current;
	if (!controller || !renderer) throw new Error("The map is not ready.");
	const canvas = drawMapImage(renderer, controller.map, contentFor(kind));
	try {
		return await encodePng(canvas);
	} finally {
		// why: a large image takes up to 1 GB, which some browsers hold on to until the canvas is made empty.
		canvas.width = 0;
		canvas.height = 0;
	}
}

/** why: each mode shows its problems in a different place. A save that worked clears only a save's own message. */
function report(problem: string | null): void {
	if (useModeStore.getState().mode === "operate") {
		const { notice, setNotice } = useOperateStore.getState();
		if (problem || isSaveProblem(notice)) setNotice(problem);
		return;
	}
	const { loadError, setLoadError } = useTimetableStore.getState();
	if (problem || isSaveProblem(loadError)) setLoadError(problem);
}

export async function saveMapImage(kind: MapImageKind): Promise<void> {
	try {
		downloadBlob(await makeImage(kind), mapImageFileName(new Date()));
		report(null);
	} catch (err) {
		console.error("mapImageFile: failed to save the image", err);
		report(saveProblem(err));
	}
}
