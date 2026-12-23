import { isOneOf } from "../../util/is-one-of";
import { record, recordField } from "../effect-journal";
import {
	Concourse,
	type Element,
	NamedElement,
	NamedLocation,
	Parapet,
	Text,
} from "../element";
import type { Platform } from "../enums";
import { ElementAlreadyExistsError } from "../errors";
import { Track } from "../track/track";
import type { TrackData, TrackKind } from "../track/track-data";
import { KIND_META, supportsPlatforms } from "../track/track-data";
import type { FontInfo, MessageCallback, TextSelectionPrompt } from "../types";
import { type HomeView, sameHomeView } from "./home-view";
import {
	getLinkedTrackReport as getLinkedTrackReportFn,
	isRailwayComplete as isRailwayCompleteFn,
	type LinkedTrackReport,
	revalidatePreferredDirections,
} from "./map-connectivity";
import {
	addLevelCrossing as addLevelCrossingFn,
	addPlatform as addPlatformFn,
	checkCanAddPlatform as checkCanAddPlatformFn,
	removeLevelCrossing as removeLevelCrossingFn,
	removePlatform as removePlatformFn,
} from "./map-platform";
import {
	changeDeleteText,
	deleteTextFromAllElements,
	linkLocalText,
	linkNewElementToText,
} from "./map-text-linking";
import {
	InvalidPictureError,
	imagesOf,
	isSameImage,
	Picture,
	type PictureImage,
	pictureTotalProblem,
} from "./pictures";

function coordKey(x: number, y: number): string {
	return `${x},${y}`;
}

export class Map_ {
	private imageSize: number = 16;
	private totalTrack: number = 0;

	private elementsByCoord = new Map<string, Element>();
	/** why: RailOS lets a timing point or siding name sit on the track it names, and neighbours still look that track up by coordinate. */
	private namedOnTrack = new Map<string, NamedLocation>();

	private tracksByKind = new Map<TrackKind, Track[]>();

	private namedLocationList: NamedLocation[] = [];
	private concourseList: Concourse[] = [];
	private parapetList: Parapet[] = [];
	private textList: Text[] = [];
	private pictures: Picture[] = [];

	private trackList: Track[] = [];

	private linkedTrack1: Track | null = null;
	private linkedTrack2: Track | null = null;

	private textToMove: Text | null = null;

	private home: HomeView | null = null;

	private textSelectionPrompt: TextSelectionPrompt | null;
	private onMessage: MessageCallback | null;

	private preferredDirRevalidateDepth = 0;

	constructor(options?: {
		textSelectionPrompt?: TextSelectionPrompt;
		onMessage?: MessageCallback;
	}) {
		this.textSelectionPrompt = options?.textSelectionPrompt ?? null;
		this.onMessage = options?.onMessage ?? null;
	}

	getTextSelectionPrompt(): TextSelectionPrompt | null {
		return this.textSelectionPrompt;
	}

	getOnMessage(): MessageCallback | null {
		return this.onMessage;
	}

	getImageSize(): number {
		return this.imageSize;
	}

	setImageSize(n: number): void {
		this.imageSize = n;
	}

	/** why: null when none was saved, and the whole railway is shown instead. */
	getHome(): HomeView | null {
		return this.home;
	}

	setHome(home: HomeView | null): void {
		if (sameHomeView(this.home, home)) return;
		recordField("home", this.home, home, (h) => {
			this.home = h;
		});
		this.home = home;
	}

	getTotalTrack(): number {
		return this.totalTrack;
	}

	clearAll(): void {
		this.elementsByCoord.clear();
		this.namedOnTrack.clear();
		this.tracksByKind.clear();
		this.namedLocationList = [];
		this.concourseList = [];
		this.parapetList = [];
		this.textList = [];
		this.pictures = [];
		this.trackList = [];
		this.totalTrack = 0;
		this.linkedTrack1 = null;
		this.linkedTrack2 = null;
		this.textToMove = null;
		this.home = null;
	}

	private getOrCreateKindArray(kind: TrackKind): Track[] {
		let arr = this.tracksByKind.get(kind);
		if (!arr) {
			arr = [];
			this.tracksByKind.set(kind, arr);
		}
		return arr;
	}

	getTracksOfKind(kind: TrackKind): Track[] {
		return this.tracksByKind.get(kind) ?? [];
	}

	forEachTrack(fn: (track: Track) => void): void {
		for (const arr of this.tracksByKind.values()) {
			for (const t of arr) fn(t);
		}
	}

	checkElementExists(x: number, y: number): boolean {
		return this.elementsByCoord.has(coordKey(x, y));
	}

	hasElementAt(x: number, y: number): boolean {
		return this.elementsByCoord.has(coordKey(x, y));
	}

	hasTrackAt(x: number, y: number): boolean {
		const el = this.elementsByCoord.get(coordKey(x, y));
		return el instanceof Track;
	}

	hasElementExcludingTrack(x: number, y: number): boolean {
		if (this.namedOnTrack.has(coordKey(x, y))) return true;
		const el = this.elementsByCoord.get(coordKey(x, y));
		return el !== undefined && !(el instanceof Track);
	}

	getElementAt(x: number, y: number): Element | null {
		return this.elementsByCoord.get(coordKey(x, y)) ?? null;
	}

	getNamedElementAt(x: number, y: number): NamedElement | null {
		const riding = this.namedOnTrack.get(coordKey(x, y));
		if (riding) return riding;
		const el = this.elementsByCoord.get(coordKey(x, y));
		if (el instanceof NamedElement) return el;
		return null;
	}

	getTrackAt(x: number, y: number): Track | null {
		const el = this.elementsByCoord.get(coordKey(x, y));
		if (el instanceof Track) return el;
		return null;
	}

	getTrackHasPlatformAt(x: number, y: number): Track | null {
		const t = this.getTrackAt(x, y);
		if (t && supportsPlatforms(t.data.kind)) {
			return t;
		}
		return null;
	}

	checkCanAddNamedLocation(x: number, y: number): boolean {
		if (this.hasElementExcludingTrack(x, y)) return false;

		const t = this.getTrackAt(x, y);
		if (!t) return true;

		const meta = KIND_META[t.data.kind];
		if (!isOneOf(meta.canAddNamedLocationSubtypes, t.data.subtype))
			return false;

		if (t.hasPlatform()) return false;
		if (t.data.kind === "straight" && t.hasLevelCrossing()) return false;

		return true;
	}

	private indexElement(el: Element): void {
		const key = el.locationToString();
		const prev = this.elementsByCoord.get(key);
		record(
			"indexElement",
			() => {
				if (prev === undefined) this.elementsByCoord.delete(key);
				else this.elementsByCoord.set(key, prev);
			},
			() => {
				this.elementsByCoord.set(key, el);
			},
		);
		this.elementsByCoord.set(key, el);
	}

	private setNamedOnTrack(key: string, nl: NamedLocation | null): void {
		const prev = this.namedOnTrack.get(key) ?? null;
		const apply = (value: NamedLocation | null) => {
			if (value) this.namedOnTrack.set(key, value);
			else this.namedOnTrack.delete(key);
		};
		record(
			"namedOnTrack",
			() => apply(prev),
			() => apply(nl),
		);
		apply(nl);
	}

	private unindexElement(x: number, y: number): void {
		const key = coordKey(x, y);
		const prev = this.elementsByCoord.get(key);
		if (prev === undefined) return;
		record(
			"unindexElement",
			() => {
				this.elementsByCoord.set(key, prev);
			},
			() => {
				this.elementsByCoord.delete(key);
			},
		);
		this.elementsByCoord.delete(key);
	}

	private pushTo<T>(list: T[], item: T): void {
		list.push(item);
		record(
			"listPush",
			() => {
				// why: undo takes back the newest first, so searching from the end keeps undoing a filled area fast.
				const i = list.lastIndexOf(item);
				if (i !== -1) list.splice(i, 1);
			},
			() => {
				list.push(item);
			},
		);
	}

	/** why: serializeMap addresses shared labels by textList index, so an undo must restore position as well as membership. */
	private removeFrom<T>(list: T[], item: T): boolean {
		const i = list.indexOf(item);
		if (i === -1) return false;
		list.splice(i, 1);
		record(
			"listRemove",
			() => {
				list.splice(i, 0, item);
			},
			() => {
				const j = list.indexOf(item);
				if (j !== -1) list.splice(j, 1);
			},
		);
		return true;
	}

	private bumpTotalTrack(delta: number): void {
		const next = this.totalTrack + delta;
		recordField("totalTrack", this.totalTrack, next, (n) => {
			this.totalTrack = n;
		});
		this.totalTrack = next;
	}

	addTrack(data: TrackData, x: number, y: number): Track {
		if (this.checkElementExists(x, y)) {
			const existing = this.getTrackAt(x, y);
			if (existing) {
				// why: a repeat of the same track is a no-op; a different element at the cell is a conflict.
				if (
					existing.data.kind === data.kind &&
					existing.data.subtype === data.subtype
				) {
					return existing;
				}
				throw new ElementAlreadyExistsError(x, y);
			}
			throw new Error(
				`Cannot add track at (${x}, ${y}): a non-track element already exists.`,
			);
		}
		const track = new Track(data, x, y);
		this.indexElement(track);
		this.pushTo(this.getOrCreateKindArray(data.kind), track);
		this.bumpTotalTrack(1);
		this.afterTrackTopologyChange();
		return track;
	}

	/** why: a deserialize must finish loading neighbours before pairs are judged, so the prune runs once at the end. */
	deferPreferredDirectionRevalidation(fn: () => void): void {
		this.preferredDirRevalidateDepth++;
		try {
			fn();
		} finally {
			this.preferredDirRevalidateDepth--;
			if (this.preferredDirRevalidateDepth === 0) {
				revalidatePreferredDirections(this);
			}
		}
	}

	private afterTrackTopologyChange(): void {
		if (this.preferredDirRevalidateDepth === 0) {
			revalidatePreferredDirections(this);
		}
	}

	addNamedLocation(nl: NamedLocation): void {
		const x = nl.getLocationX();
		const y = nl.getLocationY();
		if (this.checkCanAddNamedLocation(x, y)) {
			const track = this.getTrackAt(x, y);
			this.pushTo(this.namedLocationList, nl);
			if (track) {
				this.setNamedOnTrack(nl.locationToString(), nl);
				track.setLinkedNamedLocation(nl);
			} else {
				this.indexElement(nl);
			}
		}
	}

	createAddNamedLocation(x: number, y: number): void {
		const nl = new NamedLocation(x, y);
		this.addNamedLocation(nl);
		this.linkNewElementToText(x, y);
	}

	addConcourse(c: Concourse): void {
		if (!this.checkElementExists(c.getLocationX(), c.getLocationY())) {
			this.pushTo(this.concourseList, c);
			this.indexElement(c);
		}
	}

	createAddConcourse(x: number, y: number): void {
		const c = new Concourse(x, y);
		this.addConcourse(c);
		this.linkNewElementToText(x, y);
	}

	addParapet(p: Parapet): void {
		if (!this.checkElementExists(p.getLocationX(), p.getLocationY())) {
			this.pushTo(this.parapetList, p);
			this.indexElement(p);
		}
	}

	createAddParapet(
		parapetType: import("../enums").ParapetType,
		x: number,
		y: number,
	): void {
		const p = new Parapet(parapetType, x, y);
		this.addParapet(p);
	}

	addText(t: Text): void {
		this.pushTo(this.textList, t);
	}

	createAddText(
		x: number,
		y: number,
		readableBit: string,
		font: FontInfo,
	): Text {
		const t = new Text(x, y, readableBit, font);
		this.addText(t);
		return t;
	}

	createAddLinkText(
		x: number,
		y: number,
		readableBit: string,
		ok: boolean,
		font: FontInfo,
	): void {
		let text = readableBit;
		if (text.startsWith(" ")) text = "";
		if (text !== "" && ok) {
			const t = this.createAddText(x, y, text, font);
			this.linkLocalText(x, y, t);
		}
	}

	getTextAt(x: number, y: number): Text | null {
		for (const t of this.textList) {
			if (x >= t.getLocationX() && x <= t.getEditableX()) {
				if (y >= t.getLocationY() && y <= t.getEditableY()) {
					return t;
				}
			}
		}
		return null;
	}

	checkTextExists(x: number, y: number): boolean {
		return this.getTextAt(x, y) !== null;
	}

	deleteText(t: Text): boolean {
		return this.removeFrom(this.textList, t);
	}

	/** why: later ones are drawn over earlier ones. */
	getPictures(): readonly Picture[] {
		return this.pictures;
	}

	getPictureImages(): PictureImage[] {
		return imagesOf(this.pictures);
	}

	/** why: the same file picked twice is a new object with the same data, and must be kept once. */
	addPicture(image: PictureImage, x: number, y: number): Picture {
		const images = this.getPictureImages();
		const known = images.find((other) => isSameImage(other, image));
		if (!known) {
			const problem = pictureTotalProblem([...images, image]);
			if (problem) throw new InvalidPictureError(problem);
		}
		const picture = new Picture(known ?? image, x, y);
		this.pushTo(this.pictures, picture);
		return picture;
	}

	deletePicture(picture: Picture): boolean {
		return this.removeFrom(this.pictures, picture);
	}

	/** why: a name with nothing left to name would stay on the map as a label that belongs to nothing. */
	deleteTextIfUnused(t: Text): void {
		let used = false;
		this.forEachTrack((track) => {
			if (track.getText() === t) used = true;
		});
		const others = [...this.namedLocationList, ...this.concourseList];
		if (!used && !others.some((el) => el.getText() === t)) this.deleteText(t);
	}

	getTextToMove(): Text | null {
		return this.textToMove;
	}

	setTextToMoveAt(exactX: number, exactY: number): boolean {
		if (this.checkTextExists(exactX, exactY)) {
			this.textToMove = this.getTextAt(exactX, exactY);
			return true;
		}
		this.textToMove = null;
		return false;
	}

	setTextToMove(text: Text | null): void {
		this.textToMove = text;
	}

	moveText(x: number, y: number): void {
		if (this.textToMove) {
			const fs = this.textToMove.getFontSize();
			this.textToMove.setLocationX(x);
			this.textToMove.setLocationY(y);
			this.textToMove.setEditableX(x + fs);
			this.textToMove.setEditableY(y + fs);
		}
	}

	deleteElement(x: number, y: number): boolean {
		// why: the name sits on the track the user sees, so it is removed first and the track stays.
		const riding = this.namedOnTrack.get(coordKey(x, y));
		if (riding) {
			this.deleteNamedText(riding);
			this.removeFrom(this.namedLocationList, riding);
			this.getTrackAt(x, y)?.setLinkedNamedLocation(null);
			this.setNamedOnTrack(coordKey(x, y), null);
			return true;
		}

		const el = this.elementsByCoord.get(coordKey(x, y));
		if (!el) return false;

		this.deleteNamedText(el);

		if (el instanceof Track) {
			const linkedPartner =
				el.data.kind === "linked" ? el.getOtherLinkedTrack() : null;
			if (linkedPartner) {
				this.disconnectLinkedTrack(el, linkedPartner);
			}

			const kindArr = this.tracksByKind.get(el.data.kind);
			if (kindArr) this.removeFrom(kindArr, el);
			this.bumpTotalTrack(-1);
		} else if (el instanceof NamedLocation) {
			this.removeFrom(this.namedLocationList, el);
		} else if (el instanceof Concourse) {
			this.removeFrom(this.concourseList, el);
		} else if (el instanceof Parapet) {
			this.removeFrom(this.parapetList, el);
		}

		this.unindexElement(x, y);
		if (el instanceof Track) this.afterTrackTopologyChange();
		return true;
	}

	private deleteNamedText(el: Element): void {
		if (!(el instanceof NamedElement) || !el.getNamed()) return;
		const txt = el.getText();
		if (txt) {
			this.deleteTextFromAllElements(txt);
			this.deleteText(txt);
		}
	}

	getNamedLocationList(): NamedLocation[] {
		return this.namedLocationList;
	}

	getNamedLocationAt(x: number, y: number): NamedLocation | null {
		const riding = this.namedOnTrack.get(coordKey(x, y));
		if (riding) return riding;
		const el = this.elementsByCoord.get(coordKey(x, y));
		if (el instanceof NamedLocation) return el;
		return null;
	}

	getConcourseList(): Concourse[] {
		return this.concourseList;
	}

	getConcourseAt(x: number, y: number): Concourse | null {
		const el = this.elementsByCoord.get(coordKey(x, y));
		if (el instanceof Concourse) return el;
		return null;
	}

	getParapetList(): Parapet[] {
		return this.parapetList;
	}

	getParapetAt(x: number, y: number): Parapet | null {
		const el = this.elementsByCoord.get(coordKey(x, y));
		if (el instanceof Parapet) return el;
		return null;
	}

	getTextList(): Text[] {
		return this.textList;
	}

	textListToSaveString(): string {
		return this.textList.map((t) => t.toSaveString()).join("\n");
	}

	private connectLinkedTrack(): void {
		if (this.linkedTrack1 && this.linkedTrack2) {
			this.linkedTrack1.setOtherLinkedTrack(this.linkedTrack2);
			this.linkedTrack2.setOtherLinkedTrack(this.linkedTrack1);
		}
		this.resetConnectLinkedTrack();
		this.afterTrackTopologyChange();
	}

	private disconnectLinkedTrack(a: Track, b: Track): void {
		a.removeOtherLinkedTrack();
		b.removeOtherLinkedTrack();
		this.afterTrackTopologyChange();
	}

	private resetConnectLinkedTrack(): void {
		this.linkedTrack1 = null;
		this.linkedTrack2 = null;
	}

	getLinkedTrack1(): Track | null {
		return this.linkedTrack1;
	}

	setLinkedTrack1(t: Track | null): void {
		this.linkedTrack1 = t;
	}

	getLinkedTrack2(): Track | null {
		return this.linkedTrack2;
	}

	setLinkedTrack2(t: Track | null): void {
		this.linkedTrack2 = t;
	}

	connectTwoLinkedTracks(x: number, y: number): void {
		const clicked = this.getTrackAt(x, y);
		if (clicked?.data.kind !== "linked") return;

		if (!this.linkedTrack1) {
			this.linkedTrack1 = clicked;
		} else if (!this.linkedTrack2 && clicked !== this.linkedTrack1) {
			this.linkedTrack2 = clicked;
			// why: a portal already paired must drop that partner before it can pair with the new one.
			const clickedPartner = clicked.getOtherLinkedTrack();
			if (clickedPartner) {
				this.disconnectLinkedTrack(clicked, clickedPartner);
			}
			const firstPartner = this.linkedTrack1.getOtherLinkedTrack();
			if (firstPartner) {
				this.disconnectLinkedTrack(this.linkedTrack1, firstPartner);
			}
			this.connectLinkedTrack();
		}
	}

	checkAllLinkedTrackLinked(): boolean {
		const linkedTracks = this.getTracksOfKind("linked");
		if (linkedTracks.length % 2 === 0) {
			for (const lt of linkedTracks) {
				if (!lt.isLinked()) return false;
			}
			return true;
		}
		return false;
	}

	tracksToSaveStrings(): Map<TrackKind, string> {
		const result = new Map<TrackKind, string>();
		for (const [kind, tracks] of this.tracksByKind) {
			result.set(kind, tracks.map((t) => t.toSaveString()).join("\n"));
		}
		return result;
	}

	getTrackList(): Track[] {
		return this.trackList;
	}

	makeTrackList(): void {
		const all: Track[] = [];
		for (const arr of this.tracksByKind.values()) {
			for (const t of arr) all.push(t);
		}
		this.trackList = all;
	}

	linkLocalText(x: number, y: number, linkedText: Text): void {
		linkLocalText(this, x, y, linkedText);
	}

	deleteTextFromAllElements(t: Text): void {
		deleteTextFromAllElements(this, t);
	}

	linkNewElementToText(x: number, y: number): void {
		linkNewElementToText(this, x, y);
	}

	changeDeleteText(readableBit: string, ok: boolean, text: Text): void {
		changeDeleteText(this, readableBit, ok, text);
	}

	checkCanAddPlatform(side: Platform, x: number, y: number): boolean {
		return checkCanAddPlatformFn(this, side, x, y);
	}

	addPlatform(side: Platform, x: number, y: number): void {
		addPlatformFn(this, side, x, y);
	}

	addLevelCrossing(x: number, y: number): void {
		addLevelCrossingFn(this, x, y);
	}

	removePlatform(x: number, y: number): boolean {
		return removePlatformFn(this, x, y);
	}

	removeLevelCrossing(x: number, y: number): boolean {
		return removeLevelCrossingFn(this, x, y);
	}

	isRailwayComplete(): boolean {
		return isRailwayCompleteFn(this);
	}

	getLinkedTrackReport(): LinkedTrackReport {
		return getLinkedTrackReportFn(this);
	}
}
