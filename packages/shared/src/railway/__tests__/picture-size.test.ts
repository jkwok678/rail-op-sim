import { describe, expect, it } from "vitest";
import { pictureSize } from "../map/pictureSize";
import { createPictureImage } from "../map/pictures";
import { bmpFile, FILES, jpegFile, pngFile } from "./picture-files.fixture";

const sizeOf = (bytes: Uint8Array) =>
	pictureSize(createPictureImage("a", bytes));
const ONE_PIXEL = { width: 1 / 16, height: 1 / 16 };

describe("pictureSize", () => {
	it.each(FILES)("reads a %s, in cells of 16 pixels", (_, type, file) => {
		const image = createPictureImage("a", file(640, 24));
		expect(image.type).toBe(type);
		expect(pictureSize(image)).toEqual({ width: 40, height: 1.5 });
	});

	it("reads a BMP whose rows run from the top", () => {
		expect(sizeOf(bmpFile(32, -48))).toEqual({ width: 2, height: 3 });
	});

	it.each(FILES)("takes a %s cut short as one pixel", (_, __, file) => {
		const bytes = file(640, 24);
		for (let length = 8; length < 18; length++) {
			expect(sizeOf(bytes.slice(0, length)), `${length} bytes`).toEqual(
				length >= 10 && bytes[0] === 0x47
					? { width: 40, height: 1.5 }
					: ONE_PIXEL,
			);
		}
	});

	it("passes the markers in a JPEG that have no length", () => {
		const jpeg = jpegFile(640, 24);
		const bare = [0xff, 0x01, 0xff, 0xd0, 0xff, 0xd7];
		const padded = new Uint8Array([
			...jpeg.slice(0, 2),
			...bare,
			...jpeg.slice(2),
		]);
		expect(sizeOf(padded)).toEqual({ width: 40, height: 1.5 });
	});

	it.each(FILES)("takes a %s of no size as one pixel", (_, __, file) => {
		expect(sizeOf(file(0, 24))).toEqual(ONE_PIXEL);
		expect(sizeOf(file(24, 0))).toEqual(ONE_PIXEL);
	});

	it("takes a damaged header as one pixel", () => {
		const png = pngFile(32, 32);
		png[12] = 0;
		expect(sizeOf(png)).toEqual(ONE_PIXEL);

		const lostMarker = jpegFile(32, 32);
		lostMarker[5] = 1;
		expect(sizeOf(lostMarker)).toEqual(ONE_PIXEL);

		const noFrame = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2, 0xff, 0xc0]);
		expect(sizeOf(noFrame)).toEqual(ONE_PIXEL);
	});
});
