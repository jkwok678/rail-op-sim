import { describe, expect, it } from "vitest";
import { pngFile } from "../../__tests__/picture-files.fixture";
import { convertRailosRailway, type RailosImageFile } from "..";
import { buildRly, type PictureInput } from "./railos-builders";

const MB = 1024 * 1024;
const image = (name: string, seed = 0, size?: number): RailosImageFile => ({
	name,
	bytes: pngFile(16, 16, { seed, ...(size && { size }) }),
});

const LOGO = image("logo.png", 1);
const PLAN = image("plan.png", 2);
const TWO = [{ file: "logo.png" }, { file: "plan.png" }];
const again =
	"To include them, import again and pick all the image files along with the railway.";

function convert(graphics: PictureInput[], files: RailosImageFile[]) {
	const { map, warnings } = convertRailosRailway(
		buildRly({ active: [{ tv: 0, tag: 1, h: 0, v: 0 }], graphics }),
		files,
	);
	expect(map.getTotalTrack()).toBe(1);
	return {
		warnings,
		names: map.getPictures().map((p) => p.image.name),
		places: map.getPictures().map((p) => [p.getLocationX(), p.getLocationY()]),
		images: map.getPictureImages(),
	};
}

describe("pictures of a RailOS railway", () => {
	it("come in with nothing to warn of when all were picked", () => {
		const { names, warnings } = convert(TWO, [PLAN, LOGO]);
		expect(names).toEqual(["logo.png", "plan.png"]);
		expect(warnings).toEqual([]);
	});

	it("keep their place, counted from the corner of a cell and down", () => {
		const { places, images } = convert(
			[
				{ file: "logo.png", h: 0, v: 0 },
				{ file: "logo.png", h: 16, v: 32 },
				{ file: "logo.png", h: -8, v: -24 },
			],
			[LOGO],
		);
		expect(places).toEqual([
			[-0.5, 0.5],
			[0.5, -1.5],
			[-1, 2],
		]);
		expect(images).toHaveLength(1);
	});

	it("are named when some or none were picked", () => {
		const some = convert(TWO, [PLAN]);
		expect(some.names).toEqual(["plan.png"]);
		expect(some.warnings).toEqual([`Pictures left out: “logo.png”. ${again}`]);
		expect(convert([...TWO, ...TWO], []).warnings).toEqual([
			`Pictures left out: “logo.png”, “plan.png”. ${again}`,
		]);
	});

	it.each([
		["LOGO.PNG", "logo.png"],
		["Graphics\\Logo.png", "logo.png"],
		["../graphics/logo.png", "LOGO.png"],
		["Caf\u00e9.png", "cafe\u0301.png"],
	])("%s is found in a file called %s", (stored, name) => {
		const { names, warnings } = convert([{ file: stored }], [image(name)]);
		expect(names).toEqual([name]);
		expect(warnings).toEqual([]);
	});

	it("are named without their folder when missing", () => {
		expect(convert([{ file: "C:\\Graphics\\Logo.png" }], []).warnings).toEqual([
			`Pictures left out: “Logo.png”. ${again}`,
		]);
	});

	it("say why an image was refused, once, and keep the others", () => {
		const { names, warnings } = convert(
			[...TWO, { file: "logo.png" }],
			[{ name: "logo.png", bytes: new Uint8Array(20) }, PLAN],
		);
		expect(names).toEqual(["plan.png"]);
		expect(warnings).toEqual([
			"The picture “logo.png” is not a BMP, GIF, JPEG or PNG image.",
			`Pictures left out: “logo.png”. ${again}`,
		]);
	});

	it("leave out the one that goes over the limit, and keep a smaller one after it", () => {
		const files = [1, 2, 3, 4, 5, 6].map((seed) =>
			image(`${seed}.png`, seed, seed === 5 ? 2 * MB - 100 : 2 * MB),
		);
		const { names, warnings } = convert(
			[...files, LOGO].map(({ name }) => ({ file: name })),
			[...files, image("logo.png", 7)],
		);
		expect(names).toEqual([
			"1.png",
			"2.png",
			"3.png",
			"4.png",
			"5.png",
			"logo.png",
		]);
		expect(warnings).toEqual([
			expect.stringContaining("“6.png” takes the railway over 10 MB"),
			`Pictures left out: “6.png”. ${again}`,
		]);
	});

	it("name an image that was picked and not used", () => {
		expect(convert([{ file: "logo.png" }], [LOGO, PLAN]).warnings).toEqual([
			"Image files this railway does not use: “plan.png”.",
		]);
	});
});
