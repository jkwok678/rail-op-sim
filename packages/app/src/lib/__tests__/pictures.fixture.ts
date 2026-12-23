import {
	createPictureImage,
	Map as Map_,
	type PictureImage,
	type SerializedMap,
	serializeMap,
} from "@rail-op-sim/shared";

/** Bytes that pass for a PNG, with `seed` to tell one from another. */
export function pngImage(name: string, seed = 0, size = 32): PictureImage {
	const bytes = new Uint8Array(size);
	bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, seed]);
	return createPictureImage(name, bytes);
}

/** A railway of pictures alone, one place for each image given. */
export function pictureMap(...images: PictureImage[]): SerializedMap {
	const map = new Map_();
	map.setImageSize(1);
	images.forEach((image, i) => {
		map.addPicture(image, i + 0.5, i);
	});
	return serializeMap(map);
}
