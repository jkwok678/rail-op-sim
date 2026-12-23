import { Concourse, NamedLocation, Parapet, Text } from "../element";
import type { ParapetType } from "../enums";
import type { Track } from "../track/track";
import type { TrackData } from "../track/track-data";
import type { FontInfo, Point } from "../types";
import type { HomeView } from "./home-view";
import type { Map_ } from "./map";
import { type SerializedPictures, serializePictures } from "./pictures";

/** why: bump when the on-disk shape changes in a way old readers cannot load. */
export const SERIALIZED_MAP_VERSION = 1;

export interface SerializedTrack {
	data: TrackData;
	x: number;
	y: number;
	mainSpeed: number;
	mainLength: number;
	/** why: -1 is the track's unset sentinel for a kind with no secondary path. */
	secondarySpeed: number;
	secondaryLength: number;
	/** why: grid coordinates of the partner, and only once the two linked tracks are wired. */
	linkedTo?: [number, number];
	preferredDirections?: { entry: number; exit: number }[];
	/** why: index into SerializedMap.texts, so several elements can share one label. */
	textIndex?: number;
}

export interface SerializedNamedElement {
	x: number;
	y: number;
	/** why: index into SerializedMap.texts, so several elements can share one label. */
	textIndex?: number;
}

export interface SerializedParapet {
	type: ParapetType;
	x: number;
	y: number;
}

export interface SerializedText {
	x: number;
	y: number;
	readableText: string;
	font: FontInfo;
}

export interface SerializedMap {
	version: typeof SERIALIZED_MAP_VERSION;
	imageSize: number;
	tracks: SerializedTrack[];
	namedLocations: SerializedNamedElement[];
	concourses: SerializedNamedElement[];
	parapets: SerializedParapet[];
	texts: SerializedText[];
	home?: HomeView;
	/** why: left out when there are none, so a railway without pictures is the file it always was. */
	pictures?: SerializedPictures;
}

/** why: pictures can be 10 MB, and neither the simulation nor a save's other documents need them. */
export function withoutPictures({
	pictures: _,
	...map
}: SerializedMap): SerializedMap {
	return map;
}

export function serializeMap(map: Map_): SerializedMap {
	const textList = map.getTextList();
	const indexOfText = new Map<Text, number>();
	textList.forEach((t, i) => {
		indexOfText.set(t, i);
	});
	const textIndexOf = (label: Text | null): number | undefined =>
		label ? indexOfText.get(label) : undefined;

	const texts: SerializedText[] = textList.map((t) => ({
		x: t.getLocationX(),
		y: t.getLocationY(),
		readableText: t.getReadableText(),
		font: { ...t.getFont() },
	}));

	const tracks: SerializedTrack[] = [];
	map.forEachTrack((t) => {
		const entry: SerializedTrack = {
			data: structuredClone(t.data),
			x: t.getLocationX(),
			y: t.getLocationY(),
			// why: defaults included, so a reload does not depend on the Track constructor's seeds.
			mainSpeed: t.getTrackMainSpeed(),
			mainLength: t.getTrackMainLength(),
			secondarySpeed: t.getTrackSecondarySpeed(),
			secondaryLength: t.getTrackSecondaryLength(),
		};
		const other = t.getOtherLinkedTrack();
		if (other) entry.linkedTo = [other.getLocationX(), other.getLocationY()];
		const prefDirs = t.getPreferredDirections();
		if (prefDirs.length > 0) {
			entry.preferredDirections = prefDirs.map((p) => ({
				entry: p.entry,
				exit: p.exit,
			}));
		}
		const textIndex = textIndexOf(t.getText());
		if (textIndex !== undefined) entry.textIndex = textIndex;
		tracks.push(entry);
	});

	const serializeNamed = (
		el: NamedLocation | Concourse,
	): SerializedNamedElement => {
		const e: SerializedNamedElement = {
			x: el.getLocationX(),
			y: el.getLocationY(),
		};
		const textIndex = textIndexOf(el.getText());
		if (textIndex !== undefined) e.textIndex = textIndex;
		return e;
	};

	const home = map.getHome();
	const pictures = map.getPictures();
	return {
		version: SERIALIZED_MAP_VERSION,
		imageSize: map.getImageSize(),
		tracks,
		namedLocations: map.getNamedLocationList().map(serializeNamed),
		concourses: map.getConcourseList().map(serializeNamed),
		parapets: map.getParapetList().map((p) => ({
			type: p.getParapetType(),
			x: p.getLocationX(),
			y: p.getLocationY(),
		})),
		texts,
		...(home ? { home: { ...home } } : {}),
		...(pictures.length > 0 && { pictures: serializePictures(pictures) }),
	};
}

/** why: the caller resets the map first and re-syncs render layers; this only fills the snapshot in. */
export function deserializeMap(data: SerializedMap, target: Map_): void {
	target.setImageSize(data.imageSize);
	target.setHome(data.home ? { ...data.home } : null);
	addSavedContents(data, target, { x: 0, y: 0 });
}

type AttachLabel = (
	el: Track | NamedLocation | Concourse,
	textIndex: number | undefined,
) => void;

/** why: where each linked track says its partner is, in the coordinates of the saved data. */
type SavedLinks = Map<Track, [number, number]>;

function addSavedTracks(
	tracks: SerializedTrack[],
	target: Map_,
	offset: Point,
	attachLabel: AttachLabel,
): SavedLinks {
	const links: SavedLinks = new Map();
	for (const s of tracks) {
		const track = target.addTrack(
			structuredClone(s.data),
			s.x + offset.x,
			s.y + offset.y,
		);
		track.setTrackMainSpeed(s.mainSpeed);
		track.setTrackMainLength(s.mainLength);
		track.setTrackSecondarySpeed(s.secondarySpeed);
		track.setTrackSecondaryLength(s.secondaryLength);
		// why: the adder drops a pair an older build wrote through an impossible turn or against a one-way track.
		for (const p of s.preferredDirections ?? []) {
			track.addPreferredDirection(p.entry, p.exit);
		}
		attachLabel(track, s.textIndex);
		if (s.linkedTo) links.set(track, s.linkedTo);
	}
	return links;
}

/** why: a damaged file can link one way only, or to plain track. Such an end is left unlinked, for the author to pair again. */
function pairLinkedTracks(
	links: SavedLinks,
	target: Map_,
	{ x: dx, y: dy }: Point,
): void {
	for (const [track, [x, y]] of links) {
		const partner = target.getTrackAt(x + dx, y + dy);
		if (track.data.kind !== "linked" || partner?.data.kind !== "linked") {
			continue;
		}
		const back = links.get(partner);
		if (
			back &&
			back[0] + dx === track.getLocationX() &&
			back[1] + dy === track.getLocationY()
		) {
			track.setOtherLinkedTrack(partner);
		}
	}
}

/** why: loading a file and placing a copied area share this, so neither can miss a field the other keeps. */
export function addSavedContents(
	data: SerializedMap,
	target: Map_,
	offset: Point,
): void {
	const { x: dx, y: dy } = offset;

	// why: each addTrack would otherwise drop pairs whose neighbours have not been loaded yet.
	target.deferPreferredDirectionRevalidation(() => {
		const texts = data.texts.map((s) => {
			const t = new Text(s.x + dx, s.y + dy, s.readableText, { ...s.font });
			target.addText(t);
			return t;
		});

		const attachLabel: AttachLabel = (el, textIndex) => {
			const text = textIndex === undefined ? undefined : texts[textIndex];
			if (text) el.setText(text);
		};

		pairLinkedTracks(
			addSavedTracks(data.tracks, target, offset, attachLabel),
			target,
			offset,
		);

		for (const s of data.namedLocations) {
			const nl = new NamedLocation(s.x + dx, s.y + dy);
			target.addNamedLocation(nl);
			attachLabel(nl, s.textIndex);
		}
		for (const s of data.concourses) {
			const c = new Concourse(s.x + dx, s.y + dy);
			target.addConcourse(c);
			attachLabel(c, s.textIndex);
		}
		for (const s of data.parapets) {
			target.addParapet(new Parapet(s.type, s.x + dx, s.y + dy));
		}

		for (const place of data.pictures?.places ?? []) {
			const image = data.pictures?.images[place.image];
			if (image) target.addPicture(image, place.x + dx, place.y + dy);
		}

		target.makeTrackList();
	});
}
