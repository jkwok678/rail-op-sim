import fc from "fast-check";
import { Concourse, NamedLocation, Parapet, Text } from "../railway/element";
import { ParapetType } from "../railway/enums";
import { Map_ } from "../railway/map/map";
import {
	deserializeMap,
	type SerializedMap,
	type SerializedNamedElement,
	type SerializedTrack,
	serializeMap,
} from "../railway/map/map-serialization";
import { entriesOf, withEntries } from "../railway/timetable/entries";
import type {
	Action,
	Cell,
	Service,
	Timetable,
} from "../railway/timetable/types";
import { TRACK_KINDS, type TrackData } from "../railway/track/track-data";
import { createTrackData } from "../railway/track/track-factory";
import { SUBTYPE_SCHEMAS } from "../railway/track/track-schema";
import type { FontInfo } from "../railway/types";
import {
	line,
	linkedLine,
	nameCells,
	passingLoop,
	signalledLoop,
} from "../sim/__tests__/fixtures";

/** why: `-0` and non-finite numbers are not values the editor writes, and JSON has no spelling for them. */
const finite = fc
	.double({ noNaN: true, noDefaultInfinity: true })
	.filter((n) => !Object.is(n, -0));
/** why: graphemes, so the text is real Unicode a person could type, not lone surrogates no file format promises to keep. */
const text = fc.string({ unit: "grapheme", maxLength: 12 });

const GRID_W = 8;
const GRID_H = 5;
const gridCell = fc.tuple(
	fc.integer({ min: 0, max: GRID_W - 1 }),
	fc.integer({ min: 0, max: GRID_H - 1 }),
);

const trackData: fc.Arbitrary<TrackData> = fc
	.constantFrom(...TRACK_KINDS)
	.chain((kind) =>
		fc
			.record({
				subtype: fc.constantFrom(...SUBTYPE_SCHEMAS[kind].options),
				platform1: fc.boolean(),
				platform2: fc.boolean(),
				levelCrossing: fc.boolean(),
				aspect: fc.integer({ min: 0, max: 4 }),
			})
			.map(({ subtype, ...options }) =>
				createTrackData(kind, subtype, options),
			),
	);

const font: fc.Arbitrary<FontInfo> = fc.record(
	{
		family: fc.constantFrom("JetBrains Mono", "Inter", "serif"),
		pointSize: fc.integer({ min: 6, max: 48 }),
		bold: fc.boolean(),
		italic: fc.boolean(),
		underline: fc.boolean(),
		strikethrough: fc.boolean(),
		color: fc.constantFrom("#000000", "#ff8800", "#336699"),
	},
	{ requiredKeys: ["family", "pointSize"] },
);

const textIndex = fc.option(fc.nat(), { nil: undefined });

/**
 * why: a candidate document, written the way `deserializeMap` reads one. Cells
 * are distinct, linked tracks are paired in order and label indices are
 * wrapped onto real texts, so loading it gives a railway the editor could
 * have drawn. Anything else it would refuse is refused by the loader itself.
 */
const scatteredMapArb: fc.Arbitrary<SerializedMap> = fc
	.record({
		imageSize: fc.constantFrom(1, 16),
		tracks: fc.uniqueArray(
			fc.record({
				at: gridCell,
				data: trackData,
				mainSpeed: fc.integer({ min: 1, max: 400 }),
				mainLength: fc.integer({ min: 1, max: 5000 }),
				secondarySpeed: fc.integer({ min: 1, max: 400 }),
				secondaryLength: fc.integer({ min: 1, max: 5000 }),
				preferredDirections: fc.array(
					fc.record({
						entry: fc.integer({ min: 0, max: 9 }),
						exit: fc.integer({ min: 0, max: 9 }),
					}),
					{ maxLength: 3 },
				),
				textIndex,
			}),
			{ selector: (t) => t.at.join(","), maxLength: 16 },
		),
		texts: fc.array(
			fc.record({
				x: fc.integer({ min: -50, max: 200 }),
				y: fc.integer({ min: -50, max: 200 }),
				readableText: text,
				font,
			}),
			{ maxLength: 4 },
		),
		namedLocations: fc.array(fc.record({ at: gridCell, textIndex }), {
			maxLength: 4,
		}),
		concourses: fc.array(fc.record({ at: gridCell, textIndex }), {
			maxLength: 3,
		}),
		parapets: fc.array(
			fc.record({
				at: gridCell,
				type: fc.constantFrom(...Object.values(ParapetType)),
			}),
			{ maxLength: 3 },
		),
	})
	.map(({ imageSize, tracks, texts, namedLocations, concourses, parapets }) => {
		const xy = ([gx, gy]: [number, number]) => ({
			x: gx * imageSize,
			y: gy * imageSize,
		});
		const label = (i: number | undefined) =>
			i === undefined || texts.length === 0
				? {}
				: { textIndex: i % texts.length };
		const linked = tracks.filter((t) => t.data.kind === "linked");
		const partnerOf = (i: number) => {
			const t = tracks[i];
			const at = t ? linked.indexOf(t) : -1;
			if (at === -1) return undefined;
			const other = linked[at % 2 === 0 ? at + 1 : at - 1];
			return other ? xy(other.at) : undefined;
		};
		const named = (
			els: { at: [number, number]; textIndex?: number | undefined }[],
		) =>
			els.map(
				(e): SerializedNamedElement => ({ ...xy(e.at), ...label(e.textIndex) }),
			);
		return {
			version: 1,
			imageSize,
			tracks: tracks.map(
				({ at, textIndex: ti, preferredDirections, ...rest }, i) => {
					const partner = partnerOf(i);
					const track: SerializedTrack = {
						...rest,
						...xy(at),
						...label(ti),
						...(preferredDirections.length > 0 ? { preferredDirections } : {}),
					};
					if (partner) track.linkedTo = [partner.x, partner.y];
					return track;
				},
			),
			namedLocations: named(namedLocations),
			concourses: named(concourses),
			parapets: parapets.map(({ at, type }) => ({ type, ...xy(at) })),
			texts,
		} satisfies SerializedMap;
	});

/** why: a builder, not a map: the map is changed after it is drawn, and fast-check reuses drawn values while it shrinks a failure. */
const baseBuiltMapArb: fc.Arbitrary<() => Map_> = fc.oneof(
	fc
		.tuple(
			fc.constantFrom("X", "["),
			fc.array(fc.constantFrom("-", "P", "L", ">", "<"), {
				minLength: 1,
				maxLength: 10,
			}),
			fc.constantFrom("X", "]"),
			fc.boolean(),
		)
		.map(([left, middle, right, oneWay]) => () => {
			const tokens = [left, ...middle, right];
			const map = line(tokens.join(""), {}, { oneWay });
			tokens.forEach((token, gx) => {
				if (token === "P") nameCells(map, [gx], `Station ${gx}`);
			});
			return map;
		}),
	fc.constantFrom(passingLoop, signalledLoop, linkedLine),
);

const namedElementsArb = fc.array(
	fc.record({
		x: fc.integer({ min: -32, max: 256 }),
		y: fc.integer({ min: -32, max: 256 }),
		label: fc.option(fc.record({ readableText: text, font }), {
			nil: undefined,
		}),
	}),
	{ maxLength: 3 },
);

const parapetsArb = fc.array(
	fc.record({
		type: fc.constantFrom(...Object.values(ParapetType)),
		x: fc.integer({ min: -32, max: 256 }),
		y: fc.integer({ min: -32, max: 256 }),
	}),
	{ maxLength: 3 },
);

/** why: drawn through the map API, not the loader, so loading the saved document must give back every field and element kind exactly. */
export const builtMapArb: fc.Arbitrary<SerializedMap> = fc
	.tuple(
		baseBuiltMapArb,
		namedElementsArb,
		namedElementsArb,
		parapetsArb,
		fc.array(
			fc.record({
				mainSpeed: fc.integer({ min: 10, max: 200 }),
				mainLength: fc.integer({ min: 50, max: 1000 }),
				secondarySpeed: fc.integer({ min: 10, max: 160 }),
				secondaryLength: fc.integer({ min: 50, max: 1000 }),
			}),
			{ minLength: 1, maxLength: 4 },
		),
		fc.option(fc.record({ readableText: text, font }), { nil: undefined }),
	)
	.map(
		([
			buildMap,
			namedLocations,
			concourses,
			parapets,
			speedOverrides,
			extraText,
		]) => {
			const map = buildMap();
			let idx = 0;
			map.forEachTrack((track) => {
				const override = speedOverrides[idx % speedOverrides.length];
				idx++;
				if (!override) return;
				track.setTrackMainSpeed(override.mainSpeed);
				track.setTrackMainLength(override.mainLength);
				if (track.getTrackSecondarySpeed() !== -1) {
					track.setTrackSecondarySpeed(override.secondarySpeed);
				}
				if (track.getTrackSecondaryLength() !== -1) {
					track.setTrackSecondaryLength(override.secondaryLength);
				}
			});
			const attachNamed = <T extends NamedLocation | Concourse>(
				items: typeof namedLocations,
				create: (x: number, y: number) => T,
				add: (el: T) => void,
			) => {
				for (const item of items) {
					const el = create(item.x, item.y);
					if (item.label) {
						const t = new Text(
							item.x,
							item.y,
							item.label.readableText,
							item.label.font,
						);
						map.addText(t);
						el.setText(t);
					}
					add(el);
				}
			};
			attachNamed(
				namedLocations,
				(x, y) => new NamedLocation(x, y),
				(nl) => map.addNamedLocation(nl),
			);
			attachNamed(
				concourses,
				(x, y) => new Concourse(x, y),
				(c) => map.addConcourse(c),
			);
			for (const p of parapets) {
				map.addParapet(new Parapet(p.type, p.x, p.y));
			}
			if (extraText) {
				map.addText(new Text(0, 16, extraText.readableText, extraText.font));
			}
			return serializeMap(map);
		},
	);

/** why: also documents the loader must tidy, such as a preferred direction with no track to run to. */
export const serializedMapArb: fc.Arbitrary<SerializedMap> = fc.oneof(
	scatteredMapArb,
	builtMapArb,
);

export function loadMap(data: SerializedMap): Map_ {
	const map = new Map_();
	deserializeMap(data, map);
	return map;
}

const simTime = fc.integer({ min: 0, max: 3 * 24 * 60 * 60 });
const ref = fc.constantFrom("1A01", "1A02", "2B01", "5Z99");
const cell: fc.Arbitrary<Cell> = fc.record({
	gx: fc.integer({ min: -2, max: 40 }),
	gy: fc.integer({ min: -2, max: 40 }),
});
const location = fc.oneof(fc.constantFrom("Ashfield", "Barton"), text);

/** why: every action kind, each with its optional fields sometimes left out, since a missing key must stay missing. */
const baseActionArb: fc.Arbitrary<Action> = fc.oneof(
	fc.record(
		{
			kind: fc.constant("startNew"),
			time: simTime,
			rear: cell,
			front: cell,
			signallerControl: fc.boolean(),
		},
		{ requiredKeys: ["kind", "time", "rear", "front"] },
	),
	fc.record({
		kind: fc.constant("startNewShuttle"),
		time: simTime,
		rear: cell,
		front: cell,
		otherRef: ref,
	}),
	fc.record({
		kind: fc.constant("startFromSplit"),
		time: simTime,
		fromRef: ref,
	}),
	fc.record({
		kind: fc.constant("startNewService"),
		time: simTime,
		fromRef: ref,
	}),
	fc.record({
		kind: fc.constant("startShuttle"),
		time: simTime,
		fromRef: ref,
		otherRef: ref,
	}),
	fc.record({
		kind: fc.constant("startFromShuttle"),
		time: simTime,
		fromRef: ref,
	}),
	fc.record(
		{
			kind: fc.constant("stop"),
			location,
			arrive: simTime,
			depart: simTime,
			minDwellSeconds: fc.nat({ max: 600 }),
		},
		{ requiredKeys: ["kind", "location"] },
	),
	fc.record({ kind: fc.constant("pass"), time: simTime, location }),
	fc.record({ kind: fc.constant("changeDirection"), time: simTime }),
	fc.record(
		{
			kind: fc.constantFrom("frontSplit", "rearSplit"),
			time: simTime,
			newRef: ref,
			massPercent: fc.integer({ min: 1, max: 99 }),
			powerPercent: fc.nat({ max: 100 }),
		},
		{ requiredKeys: ["kind", "time", "newRef"] },
	),
	fc.record({ kind: fc.constant("joinedBy"), time: simTime, otherRef: ref }),
	fc.record({
		kind: fc.constant("changeDescription"),
		time: simTime,
		description: text,
	}),
	fc.record({
		kind: fc.constant("changeMaxSpeed"),
		time: simTime,
		maxSpeedKmh: finite,
	}),
	fc.record({
		kind: fc.constant("finishNewService"),
		time: simTime,
		nextRef: ref,
	}),
	fc.record({ kind: fc.constant("finishJoin"), time: simTime, otherRef: ref }),
	fc.record({
		kind: fc.constant("finishToShuttle"),
		time: simTime,
		nextRef: ref,
	}),
	fc.record({ kind: fc.constant("finishRemainHere") }),
	fc.record({
		kind: fc.constant("finishExit"),
		time: simTime,
		exits: fc.array(cell, { maxLength: 3 }),
	}),
	fc.record({
		kind: fc.constant("finishShuttleRemainHere"),
		time: simTime,
		otherRef: ref,
	}),
	fc.record({
		kind: fc.constant("finishShuttleNewService"),
		time: simTime,
		nextRef: ref,
		otherRef: ref,
	}),
);

/** why: `ActionBase.warning` applies to every action kind, not just starts and stops. */
const actionArb: fc.Arbitrary<Action> = fc
	.tuple(baseActionArb, fc.option(fc.boolean(), { nil: undefined }))
	.map(([action, warning]) =>
		warning === undefined ? action : { ...action, warning },
	);

const serviceArb: fc.Arbitrary<Service> = fc.record(
	{
		ref,
		description: text,
		train: fc.record(
			{
				startSpeedKmh: finite,
				maxSpeedKmh: finite,
				massTonnes: finite,
				brakeForceTonnes: finite,
				powerKw: finite,
				signallerSpeedKmh: finite,
			},
			{
				requiredKeys: [
					"startSpeedKmh",
					"maxSpeedKmh",
					"massTonnes",
					"brakeForceTonnes",
					"powerKw",
				],
			},
		),
		actions: fc.array(actionArb, { maxLength: 6 }),
		repeat: fc.record({
			intervalMinutes: fc.nat({ max: 120 }),
			headcodeIncrement: fc.nat({ max: 10 }),
			count: fc.nat({ max: 10 }),
		}),
	},
	{ requiredKeys: ["ref", "actions"] },
);

/**
 * why: the shape a timetable file holds, not one that would validate against
 * a railway: saving and loading must keep a half-written timetable too.
 */
export const timetableArb: fc.Arbitrary<Timetable> = fc
	.tuple(
		fc.record(
			{
				version: fc.constant(1 as const),
				title: text,
				startTime: simTime,
				services: fc.array(serviceArb, { maxLength: 4 }),
			},
			{ requiredKeys: ["version", "startTime", "services"] },
		),
		fc.array(fc.record({ text, above: fc.nat({ max: 4 }) }), { maxLength: 3 }),
	)
	.map(([timetable, comments]) =>
		withEntries(timetable, entriesOf({ ...timetable, comments })),
	);
