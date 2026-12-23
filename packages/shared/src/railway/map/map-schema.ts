import { z } from "zod";
import { ParapetType } from "../enums";
import { trackDataSchema } from "../track/track-schema";
import {
	SERIALIZED_MAP_VERSION,
	type SerializedMap,
} from "./map-serialization";
import { PICTURE_TYPES, pictureProblem, pictureTotalProblem } from "./pictures";

/** why: its own class so callers can tell a bad map file from a bug. */
export class InvalidMapError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "InvalidMapError";
	}
}

const cell = { x: z.number(), y: z.number() };
const textIndex = z.exactOptional(z.int().nonnegative());

const homeSchema = z
	.object({
		left: z.number(),
		bottom: z.number(),
		right: z.number(),
		top: z.number(),
	})
	.refine((home) => home.left < home.right && home.bottom < home.top, {
		error: "The home view has no area.",
	});

const pictureImage = z
	.object({ name: z.string(), type: z.enum(PICTURE_TYPES), data: z.string() })
	.superRefine((image, ctx) => {
		const message = pictureProblem(image);
		if (message) ctx.addIssue({ code: "custom", message });
	});

const pictures = z
	.object({
		images: z.array(pictureImage),
		places: z.array(z.object({ image: z.int().nonnegative(), ...cell })),
	})
	.superRefine(({ images, places }, ctx) => {
		const message = pictureTotalProblem(images);
		if (message) ctx.addIssue({ code: "custom", message });
		places.forEach(({ image }, i) => {
			if (image < images.length) return;
			ctx.addIssue({
				code: "custom",
				path: ["places", i, "image"],
				message: "There is no such image.",
			});
		});
	});

const serializedMapSchema = z.object({
	version: z.literal(SERIALIZED_MAP_VERSION),
	imageSize: z.number(),
	tracks: z.array(
		z.object({
			data: trackDataSchema,
			...cell,
			mainSpeed: z.number(),
			mainLength: z.number(),
			secondarySpeed: z.number(),
			secondaryLength: z.number(),
			linkedTo: z.exactOptional(z.tuple([z.number(), z.number()])),
			preferredDirections: z.exactOptional(
				z.array(z.object({ entry: z.int(), exit: z.int() })),
			),
			textIndex,
		}),
	),
	namedLocations: z.array(z.object({ ...cell, textIndex })),
	concourses: z.array(z.object({ ...cell, textIndex })),
	parapets: z.array(z.object({ type: z.enum(ParapetType), ...cell })),
	texts: z.array(
		z.object({
			...cell,
			readableText: z.string(),
			font: z.object({
				family: z.string(),
				pointSize: z.number(),
				bold: z.exactOptional(z.boolean()),
				italic: z.exactOptional(z.boolean()),
				underline: z.exactOptional(z.boolean()),
				strikethrough: z.exactOptional(z.boolean()),
				color: z.exactOptional(z.string()),
			}),
		}),
	),
	home: z.exactOptional(homeSchema),
	pictures: z.exactOptional(pictures),
}) satisfies z.ZodType<SerializedMap>;

/** why: a broken file can have thousands of bad tracks; the first few say enough. */
const MAX_LISTED_ISSUES = 3;

/**
 * why: everything `deserializeMap` reads is checked here, so a bad track subtype
 * or a missing coordinate is refused at the door instead of surfacing later as
 * an `undefined` deep inside the map.
 */
export function parseSerializedMap(input: unknown): SerializedMap {
	// why: the version is checked first so an old or foreign file gets one clear message, not a list of every field that moved.
	if (typeof input !== "object" || input === null || Array.isArray(input)) {
		throw new InvalidMapError("File is not a valid map (not an object).");
	}
	if (!("version" in input) || input.version !== SERIALIZED_MAP_VERSION) {
		const found = "version" in input ? String(input.version) : "undefined";
		throw new InvalidMapError(
			`Unsupported map version: ${found} (expected ${SERIALIZED_MAP_VERSION}).`,
		);
	}
	const result = serializedMapSchema.safeParse(input);
	if (result.success) return result.data;
	const listed = result.error.issues
		.slice(0, MAX_LISTED_ISSUES)
		.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
	const more = result.error.issues.length - listed.length;
	if (more > 0) listed.push(`…and ${more} more`);
	throw new InvalidMapError(`File is not a valid map. ${listed.join("; ")}`);
}
