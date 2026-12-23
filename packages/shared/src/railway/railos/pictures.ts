import type { Map_ } from "../map/map";
import { PICTURE_PIXELS_PER_CELL } from "../map/pictureSize";
import {
	createPictureImage,
	InvalidPictureError,
	type PictureImage,
} from "../map/pictures";

/** why: in RailOS pixels, to the top left corner. The file has the name of the image and not its data. */
export interface RlyPicture {
	file: string;
	h: number;
	v: number;
}

export interface RailosImageFile {
	name: string;
	bytes: Uint8Array;
}

const withoutFolder = (name: string): string => name.replace(/^.*[\\/]/, "");

/** why: Windows ignores capitals in a file name, and a Mac may keep an accent apart from its letter. */
const fileKey = (name: string): string =>
	withoutFolder(name).normalize().toLowerCase();

const listed = (names: Iterable<string>): string =>
	[...names].map((name) => `“${name}”`).join(", ");

/** why: a missing or refused image must not stop the railway, so each comes back as a warning. */
export function placeRailosPictures(
	map: Map_,
	pictures: readonly RlyPicture[],
	files: readonly RailosImageFile[],
): string[] {
	const picked = new Map(files.map((file) => [fileKey(file.name), file]));
	const images = new Map<string, PictureImage>();
	const leftOut = new Map<string, string>();
	const warnings: string[] = [];

	for (const { file: name, h, v } of pictures) {
		const key = fileKey(name);
		const file = picked.get(key);
		if (leftOut.has(key)) continue;
		if (!file) {
			leftOut.set(key, withoutFolder(name));
			continue;
		}
		try {
			const image =
				images.get(key) ?? createPictureImage(file.name, file.bytes);
			// why: pixels count from the corner of a cell and down, and a position on the map from the middle of one and up.
			map.addPicture(
				image,
				h / PICTURE_PIXELS_PER_CELL - 0.5,
				0.5 - v / PICTURE_PIXELS_PER_CELL,
			);
			images.set(key, image);
		} catch (err) {
			if (!(err instanceof InvalidPictureError)) throw err;
			leftOut.set(key, withoutFolder(name));
			warnings.push(err.message);
		}
	}

	if (leftOut.size > 0) {
		warnings.push(
			`Pictures left out: ${listed(leftOut.values())}. To include them, import again and pick all the image files along with the railway.`,
		);
	}
	const unused = files.filter(({ name }) => {
		const key = fileKey(name);
		return !images.has(key) && !leftOut.has(key);
	});
	if (unused.length > 0) {
		warnings.push(
			`Image files this railway does not use: ${listed(unused.map(({ name }) => name))}.`,
		);
	}
	return warnings;
}
