import {
	createPictureImage,
	isSameImage,
	PICTURE_TYPES,
	type PictureImage,
} from "@rail-op-sim/shared";
import { placement } from "#/editor/placement";
import { isSaveProblem, pickFiles } from "#/lib/documentFile";
import { useEditorStore } from "#/store/editor-store";
import { useTimetableStore } from "#/store/timetable-store";

export async function choosePictureFile(): Promise<void> {
	const { setLoadError } = useTimetableStore.getState();
	try {
		const files = await pickFiles(PICTURE_TYPES.join(","), { multiple: false });
		const file = files?.[0];
		if (!file) return;
		const bytes = new Uint8Array(await file.arrayBuffer());
		const image = createPictureImage(file.name, bytes);
		// why: the tool may have been put down while the file was read.
		const { labelKind, setPictureToPlace } = useEditorStore.getState();
		if (labelKind === "picture") setPictureToPlace(image);
		if (!isSaveProblem(useTimetableStore.getState().loadError)) {
			setLoadError(null);
		}
	} catch (err) {
		setLoadError(err instanceof Error ? err.message : String(err));
	}
}

/** why: the chosen picture is on no map until its first click, and must be seen before that. */
export function picturesToOffer(chosen: PictureImage | null): PictureImage[] {
	const images = placement.current?.map.getPictureImages() ?? [];
	if (!chosen || images.some((image) => isSameImage(image, chosen))) {
		return images;
	}
	return [...images, chosen];
}
