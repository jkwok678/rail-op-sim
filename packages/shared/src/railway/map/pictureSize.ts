import { type PictureImage, type PictureType, pictureBytes } from "./pictures";

interface PictureSize {
	width: number;
	height: number;
}

/** why: RailOS draws a cell 16 pixels wide, and authors size their pictures for that. */
export const PICTURE_PIXELS_PER_CELL = 16;

const CHUNK_IHDR = 0x49484452;

function pngSize(view: DataView): PictureSize | null {
	if (view.getUint32(12) !== CHUNK_IHDR) return null;
	return { width: view.getUint32(16), height: view.getUint32(20) };
}

function gifSize(view: DataView): PictureSize {
	return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
}

/** why: the header OS/2 used, the only one with sizes of two bytes. */
const OLD_BMP_HEADER = 12;

function bmpSize(view: DataView): PictureSize {
	if (view.getUint32(14, true) === OLD_BMP_HEADER) {
		return {
			width: view.getUint16(18, true),
			height: view.getUint16(20, true),
		};
	}
	// why: a height below zero only says that the rows run from the top.
	return {
		width: view.getInt32(18, true),
		height: Math.abs(view.getInt32(22, true)),
	};
}

/** why: these three lie among the frame markers, and hold tables instead of a size. */
const TABLE_MARKERS: ReadonlySet<number> = new Set([0xc4, 0xc8, 0xcc]);

const isFrame = (marker: number): boolean =>
	marker >= 0xc0 && marker <= 0xcf && !TABLE_MARKERS.has(marker);

/** why: these stand alone, with no length after them to skip by. */
const isBare = (marker: number): boolean =>
	marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8);

const START_OF_SCAN = 0xda;

/** why: the size comes after any number of other segments, and a photo may carry a small copy of itself in one of them. */
function jpegSize(view: DataView): PictureSize | null {
	let at = 2;
	for (;;) {
		if (view.getUint8(at) !== 0xff) return null;
		const marker = view.getUint8(at + 1);
		// why: any number of 0xff may stand before a marker.
		if (marker === 0xff) {
			at += 1;
			continue;
		}
		if (isBare(marker)) {
			at += 2;
			continue;
		}
		if (marker === START_OF_SCAN) return null;
		if (isFrame(marker)) {
			return { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
		}
		at += 2 + view.getUint16(at + 2);
	}
}

const READ_SIZE: Record<PictureType, (view: DataView) => PictureSize | null> = {
	"image/bmp": bmpSize,
	"image/gif": gifSize,
	"image/jpeg": jpegSize,
	"image/png": pngSize,
};

function readPixelSize(image: PictureImage): PictureSize | null {
	try {
		const size = READ_SIZE[image.type](
			new DataView(pictureBytes(image).buffer),
		);
		return size && size.width > 0 && size.height > 0 ? size : null;
	} catch {
		// why: a file cut short ends before its size does.
		return null;
	}
}

/** why: a picture that cannot be read counts as its top left corner. One pixel, as a bare point on the line between two cells would be in both. */
const UNREADABLE: PictureSize = { width: 1, height: 1 };

/** why: a held piece asks at each cell the pointer crosses, and up to 2 MB is decoded to answer. */
const known = new WeakMap<PictureImage, PictureSize>();

/** why: in cells, the unit of its position. */
export function pictureSize(image: PictureImage): PictureSize {
	const before = known.get(image);
	if (before) return before;
	const { width, height } = readPixelSize(image) ?? UNREADABLE;
	const size = {
		width: width / PICTURE_PIXELS_PER_CELL,
		height: height / PICTURE_PIXELS_PER_CELL,
	};
	known.set(image, size);
	return size;
}
