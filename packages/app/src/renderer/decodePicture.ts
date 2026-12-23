import { type PictureImage, pictureBytes } from "@rail-op-sim/shared";

/** why: a graphics card refuses a texture larger than its limit, and nearly all of them take this. */
const MAX_TEXTURE_SIDE = 8192;

export interface DecodedPicture {
	bitmap: ImageBitmap;
	/** why: the bitmap may have been shrunk to fit, and the picture keeps its size on the map. */
	width: number;
	height: number;
}

export async function decodePicture(
	image: PictureImage,
): Promise<DecodedPicture> {
	const bitmap = await createImageBitmap(
		new Blob([pictureBytes(image)], { type: image.type }),
	);
	const { width, height } = bitmap;
	const shrink = MAX_TEXTURE_SIDE / Math.max(width, height);
	if (shrink >= 1) return { bitmap, width, height };
	try {
		const smaller = await createImageBitmap(bitmap, {
			resizeWidth: Math.max(1, Math.floor(width * shrink)),
			resizeHeight: Math.max(1, Math.floor(height * shrink)),
		});
		return { bitmap: smaller, width, height };
	} finally {
		bitmap.close();
	}
}
