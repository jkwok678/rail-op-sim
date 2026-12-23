import { recordField } from "../effect-journal";
import { RailwayError } from "../errors";

export const PICTURE_TYPES = [
	"image/bmp",
	"image/gif",
	"image/jpeg",
	"image/png",
] as const;

export type PictureType = (typeof PICTURE_TYPES)[number];

/** why: never changed once made, so a map, its undo history and a save can share one of up to 2 MB. */
export interface PictureImage {
	readonly name: string;
	readonly type: PictureType;
	/** why: base64, because a railway file is JSON or YAML text. */
	readonly data: string;
}

/** why: `image` is an index into the images, so one used ten times is written once. */
export interface SerializedPicturePlace {
	image: number;
	x: number;
	y: number;
}

export interface SerializedPictures {
	images: PictureImage[];
	places: SerializedPicturePlace[];
}

export class InvalidPictureError extends RailwayError {
	constructor(message: string) {
		super(message);
		this.name = "InvalidPictureError";
	}
}

/**
 * why: the position is that of the top left corner, in the cell coordinates
 * labels use. A whole number is the middle of a cell, so the corner of cell
 * (0, 0) is at (-0.5, 0.5).
 */
export class Picture {
	constructor(
		readonly image: PictureImage,
		private x: number,
		private y: number,
	) {}

	getLocationX(): number {
		return this.x;
	}

	getLocationY(): number {
		return this.y;
	}

	moveTo(x: number, y: number): void {
		recordField("pictureX", this.x, x, (value) => {
			this.x = value;
		});
		recordField("pictureY", this.y, y, (value) => {
			this.y = value;
		});
		this.x = x;
		this.y = y;
	}
}

/** why: a file picked twice makes two objects, and may have been renamed in between. */
export const isSameImage = (a: PictureImage, b: PictureImage): boolean =>
	a === b || (a.type === b.type && a.data === b.data);

const MB = 1024 * 1024;
const MAX_PICTURE_MB = 2;
const MAX_RAILWAY_PICTURES_MB = 10;

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

const FIRST_BYTES: readonly [PictureType, readonly number[]][] = [
	["image/bmp", [0x42, 0x4d]],
	["image/gif", [0x47, 0x49, 0x46, 0x38]],
	["image/jpeg", [0xff, 0xd8, 0xff]],
	["image/png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
];

/** why: enough base64 for the longest of the first bytes, so 2 MB is not decoded to read eight. */
const FIRST_CHARACTERS = 12;

/** why: the name of a file proves nothing, and an SVG can carry scripts and links. */
function typeOfBytes(bytes: Uint8Array): PictureType | null {
	const match = FIRST_BYTES.find(([, first]) =>
		first.every((byte, i) => bytes[i] === byte),
	);
	return match ? match[0] : null;
}

function decodeBase64(data: string): Uint8Array<ArrayBuffer> {
	const text = atob(data);
	const bytes = new Uint8Array(text.length);
	for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
	return bytes;
}

/** why: a call takes only so many arguments, and 2 MB is far more. */
const ENCODE_CHUNK = 0x8000;

function encodeBase64(bytes: Uint8Array): string {
	let text = "";
	for (let i = 0; i < bytes.length; i += ENCODE_CHUNK) {
		text += String.fromCharCode(...bytes.subarray(i, i + ENCODE_CHUNK));
	}
	return btoa(text);
}

export const pictureBytes = (image: PictureImage): Uint8Array<ArrayBuffer> =>
	decodeBase64(image.data);

function byteLength({ data }: PictureImage): number {
	const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
	return (data.length / 4) * 3 - padding;
}

const tooLarge = (name: string): string =>
	`The picture “${name}” is larger than ${MAX_PICTURE_MB} MB, the most one picture can be.`;

const wrongType = (name: string): string =>
	`The picture “${name}” is not a BMP, GIF, JPEG or PNG image.`;

/** why: the size is judged before the text is searched, so a huge file is refused at once. */
export function pictureProblem(image: PictureImage): string | null {
	const { name, type, data } = image;
	if (byteLength(image) > MAX_PICTURE_MB * MB) return tooLarge(name);
	if (data.length % 4 !== 0 || !BASE64.test(data)) {
		return `The data of the picture “${name}” is damaged.`;
	}
	const found = typeOfBytes(decodeBase64(data.slice(0, FIRST_CHARACTERS)));
	if (found === null) return wrongType(name);
	return found === type
		? null
		: `The picture “${name}” says it is ${type}, but it is ${found}.`;
}

export function pictureTotalProblem(
	images: Iterable<PictureImage>,
): string | null {
	let total = 0;
	for (const image of images) {
		total += byteLength(image);
		if (total > MAX_RAILWAY_PICTURES_MB * MB) {
			return `The picture “${image.name}” takes the railway over ${MAX_RAILWAY_PICTURES_MB} MB of pictures, the most it can hold.`;
		}
	}
	return null;
}

/** why: a piece from another map holds its own copy of an image this map may already have. */
export function distinctImages(images: Iterable<PictureImage>): PictureImage[] {
	const distinct: PictureImage[] = [];
	for (const image of new Set(images)) {
		if (!distinct.some((other) => isSameImage(other, image))) {
			distinct.push(image);
		}
	}
	return distinct;
}

/** why: the only way from a file the user picks to a picture on the map. */
export function createPictureImage(
	name: string,
	bytes: Uint8Array,
): PictureImage {
	if (bytes.length > MAX_PICTURE_MB * MB) {
		throw new InvalidPictureError(tooLarge(name));
	}
	const type = typeOfBytes(bytes);
	if (type === null) throw new InvalidPictureError(wrongType(name));
	return { name, type, data: encodeBase64(bytes) };
}

/** why: an image leaves with its last picture, so a save drops it, while the undo history still holds it. */
export const imagesOf = (pictures: readonly Picture[]): PictureImage[] => [
	...new Set(pictures.map((picture) => picture.image)),
];

export function serializePictures(
	pictures: readonly Picture[],
): SerializedPictures {
	const images = imagesOf(pictures);
	const indexOf = new Map(images.map((image, index) => [image, index]));
	const places: SerializedPicturePlace[] = [];
	for (const picture of pictures) {
		const image = indexOf.get(picture.image);
		if (image === undefined) continue;
		places.push({
			image,
			x: picture.getLocationX(),
			y: picture.getLocationY(),
		});
	}
	return { images, places };
}
