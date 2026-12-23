import { describe, expect, it } from "vitest";
import {
	beginRecording,
	endRecording,
	redoEntries,
	undoEntries,
} from "../effect-journal";
import { Map_ } from "../map";
import { parseSerializedMap } from "../map/map-schema";
import {
	deserializeMap,
	serializeMap,
	withoutPictures,
} from "../map/map-serialization";
import {
	createPictureImage,
	InvalidPictureError,
	type PictureImage,
	pictureBytes,
} from "../map/pictures";
import { defined } from "./test-helpers";

const MB = 1024 * 1024;
const FIRST = {
	"image/bmp": [0x42, 0x4d],
	"image/gif": [0x47, 0x49, 0x46, 0x38, 0x39, 0x61],
	"image/jpeg": [0xff, 0xd8, 0xff, 0xe0],
	"image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
};
const SVG = new Uint8Array(
	[...'<svg onload="alert(1)"/>'].map((c) => c.charCodeAt(0)),
);

/** A PNG header, `seed` to make it differ from the others, and zeros up to `size`. */
function pngBytes(size = 16, seed = 0): Uint8Array {
	const bytes = new Uint8Array(size);
	bytes.set([...FIRST["image/png"], seed]);
	return bytes;
}
const png = (name: string, size?: number, seed?: number): PictureImage =>
	createPictureImage(name, pngBytes(size, seed));

/** `size` decoded bytes, without the check that making one properly does. */
const forged = (name: string, size: number): PictureImage => ({
	name,
	type: "image/png",
	data: `iVBORw0KGgoA${"A".repeat((size / 3) * 4 - 12)}`,
});

const savedWith = (images: PictureImage[], image = 0) => ({
	...serializeMap(new Map_()),
	pictures: { images, places: [{ image, x: 0, y: 0 }] },
});

function record(edit: () => void) {
	beginRecording();
	edit();
	return endRecording();
}

const positions = (map: Map_) =>
	map.getPictures().map((p) => [p.getLocationX(), p.getLocationY()]);

describe("createPictureImage", () => {
	it.each(Object.entries(FIRST))("tells %s by its bytes", (type, first) => {
		const image = createPictureImage("a.txt", new Uint8Array(first));
		expect(image).toMatchObject({ name: "a.txt", type });
		expect([...pictureBytes(image)]).toEqual(first);
	});

	it("keeps every byte of a large picture", () => {
		const bytes = pngBytes(100_001).map((byte, i) => (i < 9 ? byte : i % 256));
		expect(pictureBytes(createPictureImage("a", bytes))).toEqual(bytes);
	});

	it.each([
		["an SVG called PNG", SVG],
		["an empty file", new Uint8Array()],
	])("refuses %s, by name", (_, bytes) => {
		expect(() => createPictureImage("logo.png", bytes)).toThrow(
			"The picture “logo.png” is not a BMP, GIF, JPEG or PNG image.",
		);
	});

	it("takes 2 MB and not a byte more", () => {
		expect(pictureBytes(png("a", 2 * MB))).toHaveLength(2 * MB);
		expect(() => png("big.png", 2 * MB + 1)).toThrow(
			"“big.png” is larger than 2 MB",
		);
	});
});

describe("pictures on the map", () => {
	it("stores an image once however often it is used or picked", () => {
		const map = new Map_();
		map.addPicture(png("a"), 0, 0);
		map.addPicture(png("a"), 1.25, -2.5);
		map.addPicture(png("b", 16, 1), 3, 3);
		const { images, places } = defined(serializeMap(map).pictures);
		expect(images.map(({ name }) => name)).toEqual(["a", "b"]);
		expect(places).toEqual([
			{ image: 0, x: 0, y: 0 },
			{ image: 0, x: 1.25, y: -2.5 },
			{ image: 1, x: 3, y: 3 },
		]);
	});

	it("undoes and redoes adding, moving and deleting", () => {
		const map = new Map_();
		const first = map.addPicture(png("a"), 0, 0);
		map.addPicture(png("b", 16, 1), 9, 9);
		const move = record(() => first.moveTo(4.5, 5.5));
		expect(positions(map)).toEqual([
			[4.5, 5.5],
			[9, 9],
		]);
		const remove = record(() => map.deletePicture(first));
		expect(serializeMap(map).pictures?.images).toHaveLength(1);

		undoEntries(map, remove);
		expect(map.getPictureImages().map(({ name }) => name)).toEqual(["a", "b"]);
		undoEntries(map, move);
		expect(positions(map)).toEqual([
			[0, 0],
			[9, 9],
		]);
		redoEntries(map, [...move, ...remove]);
		expect(positions(map)).toEqual([[9, 9]]);

		const add = record(() => map.addPicture(png("c", 16, 2), 1, 1));
		undoEntries(map, add);
		expect(positions(map)).toEqual([[9, 9]]);
	});

	it("saves no pictures once the last is gone, and none after a clear", () => {
		const map = new Map_();
		const before = serializeMap(map);
		map.deletePicture(map.addPicture(png("a"), 0, 0));
		expect(serializeMap(map)).toEqual(before);
		map.addPicture(png("a"), 0, 0);
		map.clearAll();
		expect(map.getPictures()).toEqual([]);
	});

	it("holds 10 MB, counting an image once", () => {
		const map = new Map_();
		for (let seed = 0; seed < 5; seed++) {
			map.addPicture(png(`${seed}`, 2 * MB, seed), 0, 0);
		}
		map.addPicture(png("again", 2 * MB, 4), 1, 1);
		const add = () => map.addPicture(png("last.png", 16, 9), 0, 0);
		expect(add).toThrow(InvalidPictureError);
		expect(add).toThrow("“last.png” takes the railway over 10 MB");
		expect(map.getPictures()).toHaveLength(6);
	});
});

describe("pictures in a railway file", () => {
	it("come back from the file as they were", () => {
		const map = new Map_();
		map.addPicture(png("b", 16, 1), 3, 3);
		map.addPicture(png("a"), -0.5, 0.0625);
		const saved = serializeMap(map);
		const loaded = new Map_();
		deserializeMap(
			parseSerializedMap(JSON.parse(JSON.stringify(saved))),
			loaded,
		);
		expect(serializeMap(loaded)).toEqual(saved);
	});

	it("leave no trace in a file that has none", () => {
		const saved = serializeMap(new Map_());
		expect(Object.keys(saved)).toEqual([
			"version",
			"imageSize",
			"tracks",
			"namedLocations",
			"concourses",
			"parapets",
			"texts",
		]);
		expect(withoutPictures(savedWith([png("a")]))).toEqual(saved);
	});

	it("are accepted at both limits", () => {
		const image = png("a", 2 * MB);
		expect(() => parseSerializedMap(savedWith([image]))).not.toThrow();
		expect(() =>
			parseSerializedMap(savedWith(Array(5).fill(image))),
		).not.toThrow();
	});

	it.each([
		[
			"an image over 2 MB",
			() => savedWith([forged("big.png", 2 * MB + 1)]),
			"“big.png” is larger than 2 MB",
		],
		[
			"more than 10 MB in all",
			() =>
				savedWith([...Array(5).fill(png("a", 2 * MB)), png("last.png", 16, 1)]),
			"“last.png” takes the railway over 10 MB",
		],
		[
			"an SVG that claims to be a PNG",
			() =>
				savedWith([
					{ name: "x.png", type: "image/png", data: "PHN2ZyBvbmxvYWQ9" },
				]),
			"“x.png” is not a BMP, GIF, JPEG or PNG image",
		],
		[
			"a GIF that claims to be a PNG",
			() =>
				savedWith([
					{
						...createPictureImage("x", new Uint8Array(FIRST["image/gif"])),
						type: "image/png",
					},
				]),
			"“x” says it is image/png, but it is image/gif",
		],
		[
			"a type it does not know",
			() => ({
				...serializeMap(new Map_()),
				pictures: {
					images: [{ ...png("x"), type: "image/svg+xml" }],
					places: [],
				},
			}),
			"pictures.images.0.type",
		],
		[
			"data that is not base64",
			() => savedWith([{ ...png("x"), data: "iVBORw0KGgo<" }]),
			"The data of the picture “x” is damaged",
		],
		[
			"no data",
			() => savedWith([{ ...png("x"), data: "" }]),
			"The data of the picture “x” is damaged",
		],
		[
			"a place whose image is missing",
			() => savedWith([png("x")], 1),
			"pictures.places.0.image: There is no such image.",
		],
	])("are refused with %s", (_, file, message) => {
		expect(() => parseSerializedMap(file())).toThrow(message);
	});
});
