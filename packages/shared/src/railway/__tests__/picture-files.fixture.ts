import type { PictureType } from "../map/pictures";

const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];
const u32 = (n: number) => [...u16(n >>> 16), ...u16(n)];
const u16le = (n: number) => u16(n).reverse();
const u32le = (n: number) => u32(n).reverse();
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** `seed` and `size` fill what follows the header, to make a file differ or be large. */
export function pngFile(
	width: number,
	height: number,
	{ seed = 0, size = 34 } = {},
): Uint8Array<ArrayBuffer> {
	const bytes = new Uint8Array(size);
	bytes.set([
		...[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
		...u32(13),
		...ascii("IHDR"),
		...u32(width),
		...u32(height),
		seed,
	]);
	return bytes;
}

export const gifFile = (width: number, height: number) =>
	new Uint8Array([...ascii("GIF89a"), ...u16le(width), ...u16le(height), 0]);

const BMP_FILE_HEADER = [...ascii("BM"), ...Array<number>(12).fill(0)];

export const bmpFile = (width: number, height: number) =>
	new Uint8Array([
		...BMP_FILE_HEADER,
		...u32le(40),
		...u32le(width),
		...u32le(height),
	]);

export const oldBmpFile = (width: number, height: number) =>
	new Uint8Array([
		...BMP_FILE_HEADER,
		...u32le(12),
		...u16le(width),
		...u16le(height),
	]);

const segment = (marker: number, body: number[]) => [
	0xff,
	marker,
	...u16(body.length + 2),
	...body,
];

/** `frame` is 0xc0 for a baseline file and 0xc2 for a progressive one. */
export function jpegFile(width: number, height: number, frame = 0xc0) {
	const sized = (w: number, h: number) =>
		segment(frame, [8, ...u16(h), ...u16(w), 3]);
	return new Uint8Array([
		...[0xff, 0xd8],
		// why: a photo carries a small copy of itself, whose size is not the picture's.
		...segment(0xe1, [...ascii("Exif"), 0xff, 0xd8, ...sized(5, 5)]),
		...segment(0xc4, [1, 2, 3, 4, 5, 6, 7, 8]),
		0xff,
		...sized(width, height),
		...segment(0xda, [0]),
	]);
}

export const FILES: [
	string,
	PictureType,
	(w: number, h: number) => Uint8Array,
][] = [
	["PNG", "image/png", pngFile],
	["GIF", "image/gif", gifFile],
	["BMP", "image/bmp", bmpFile],
	["old BMP", "image/bmp", oldBmpFile],
	["JPEG", "image/jpeg", jpegFile],
	["progressive JPEG", "image/jpeg", (w, h) => jpegFile(w, h, 0xc2)],
];
