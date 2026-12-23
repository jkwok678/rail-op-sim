import { record, recordField } from "../effect-journal";
import { NamedElement, type NamedLocation } from "../element";
import type { SignalAspectValue } from "./signal-aspects";
import {
	DEFAULT_MAIN_LENGTH,
	DEFAULT_MAIN_SPEED,
	DEFAULT_SECONDARY_LENGTH,
	DEFAULT_SECONDARY_SPEED,
} from "./track-color";
import type { TrackData } from "./track-data";
import {
	getLinksForSubtype,
	hasSecondaryPath,
	isTraversableLinkPair,
	kindToLabel,
	LINK_CENTRE,
	oppositeLink,
	subtypeToCode,
	supportsLevelCrossing,
	supportsPlatforms,
} from "./track-data";

/** why: link indices 0–8, one entry→exit pair per travel direction, matching railway-dot-exe ELink/XLink so switch routes stay distinct. */
export interface PreferredDirection {
	entry: number;
	exit: number;
}

/** why: "mixed" only happens on multi-route cells, where each route is mirrored or not on its own. */
export type TrackDirectionality =
	| "none"
	| "one-way"
	| "bidirectional"
	| "mixed";

export class Track extends NamedElement {
	readonly data: TrackData;

	trackMainSpeed: number = DEFAULT_MAIN_SPEED;
	trackMainLength: number = DEFAULT_MAIN_LENGTH;
	trackSecondarySpeed: number;
	trackSecondaryLength: number;
	/** why: bit i set means link i is active. */
	readonly linkMask: number;

	/** why: placement-time identity, like speed, so restoreDefaults does not clear it. */
	preferredDirections: PreferredDirection[] = [];

	linkedNamedLocation: NamedLocation | null = null;
	/** why: connectivity traversal marks cells it has already visited. */
	found: boolean = false;

	/** why: only a linked track has a partner. */
	otherLinkedTrack: Track | null = null;

	constructor(data: TrackData, x: number, y: number) {
		super(x, y);
		this.data = data;

		if (hasSecondaryPath(data.kind)) {
			this.trackSecondarySpeed = DEFAULT_SECONDARY_SPEED;
			this.trackSecondaryLength = DEFAULT_SECONDARY_LENGTH;
		} else {
			this.trackSecondarySpeed = -1;
			this.trackSecondaryLength = -1;
		}

		let mask = 0;
		for (const idx of getLinksForSubtype(data.kind, data.subtype)) {
			mask |= 1 << idx;
		}
		this.linkMask = mask;
	}

	getTrackMainSpeed(): number {
		return this.trackMainSpeed;
	}

	getTrackMainLength(): number {
		return this.trackMainLength;
	}

	getTrackSecondarySpeed(): number {
		return this.trackSecondarySpeed;
	}

	getTrackSecondaryLength(): number {
		return this.trackSecondaryLength;
	}

	setTrackMainSpeed(v: number): void {
		recordField("mainSpeed", this.trackMainSpeed, v, (x) => {
			this.trackMainSpeed = x;
		});
		this.trackMainSpeed = v;
	}

	setTrackMainLength(v: number): void {
		recordField("mainLength", this.trackMainLength, v, (x) => {
			this.trackMainLength = x;
		});
		this.trackMainLength = v;
	}

	setTrackSecondarySpeed(v: number): void {
		if (hasSecondaryPath(this.data.kind)) {
			recordField("secondarySpeed", this.trackSecondarySpeed, v, (x) => {
				this.trackSecondarySpeed = x;
			});
			this.trackSecondarySpeed = v;
		}
	}

	setTrackSecondaryLength(v: number): void {
		if (hasSecondaryPath(this.data.kind)) {
			recordField("secondaryLength", this.trackSecondaryLength, v, (x) => {
				this.trackSecondaryLength = x;
			});
			this.trackSecondaryLength = v;
		}
	}

	restoreDefaults(): void {
		this.setTrackMainSpeed(DEFAULT_MAIN_SPEED);
		this.setTrackMainLength(DEFAULT_MAIN_LENGTH);
		if (hasSecondaryPath(this.data.kind)) {
			this.setTrackSecondarySpeed(DEFAULT_SECONDARY_SPEED);
			this.setTrackSecondaryLength(DEFAULT_SECONDARY_LENGTH);
		}
	}

	mainSpeedLengthToString(): string {
		return `${this.trackMainSpeed},${this.trackMainLength}`;
	}

	secondarySpeedLengthToString(): string {
		return `${this.trackSecondarySpeed},${this.trackSecondaryLength}`;
	}

	getLinkAt(link: number): boolean {
		return (this.linkMask & (1 << link)) !== 0;
	}

	getPreferredDirections(): readonly PreferredDirection[] {
		return this.preferredDirections;
	}

	/** why: a preferred direction may point into the edge opposite a buffer or exit's only link, matching railway-dot-exe; a linked track's mouth is a hop, not a place a route may end. */
	isTerminusDeadEnd(link: number): boolean {
		if (link === LINK_CENTRE) return false;
		// why: exactly one active link means linkMask is a non-zero power of two.
		if (this.linkMask === 0 || (this.linkMask & (this.linkMask - 1)) !== 0) {
			return false;
		}
		const only = Math.log2(this.linkMask);
		return link === oppositeLink(only);
	}

	/** why: an impossible turn, a direction against a one-way track, or a repeat of the same pair is rejected so the recorded routes stay runnable. */
	addPreferredDirection(entry: number, exit: number): boolean {
		const usable = (link: number): boolean =>
			this.getLinkAt(link) || this.isTerminusDeadEnd(link);
		if (!usable(entry) || !usable(exit)) return false;
		if (
			!isTraversableLinkPair(
				this.data.kind,
				this.data.subtype,
				entry,
				exit,
				true,
			)
		) {
			return false;
		}
		if (
			this.preferredDirections.some((p) => p.entry === entry && p.exit === exit)
		) {
			return false;
		}
		this.preferredDirections.push({ entry, exit });
		record(
			"addPreferredDirection",
			() => {
				const i = this.preferredDirections.findIndex(
					(p) => p.entry === entry && p.exit === exit,
				);
				if (i !== -1) this.preferredDirections.splice(i, 1);
			},
			() => {
				this.preferredDirections.push({ entry, exit });
			},
		);
		return true;
	}

	/** why: only the exact pair is removed, so undoing one direction of a two-way route leaves the other running. */
	removePreferredDirection(entry: number, exit: number): boolean {
		const i = this.preferredDirections.findIndex(
			(p) => p.entry === entry && p.exit === exit,
		);
		if (i === -1) return false;
		const [removed] = this.preferredDirections.splice(i, 1);
		if (!removed) return false;
		// why: splicing back skips addPreferredDirection, which would re-validate against a topology the undo has not restored yet.
		record(
			"removePreferredDirection",
			() => {
				this.preferredDirections.splice(i, 0, removed);
			},
			() => {
				const j = this.preferredDirections.findIndex(
					(p) => p.entry === entry && p.exit === exit,
				);
				if (j !== -1) this.preferredDirections.splice(j, 1);
			},
		);
		return true;
	}

	/** why: each pair goes through removePreferredDirection so the clear is journalled and can be undone. */
	clearPreferredDirections(): void {
		for (const pair of [...this.preferredDirections]) {
			this.removePreferredDirection(pair.entry, pair.exit);
		}
	}

	hasPreferredDirection(): boolean {
		return this.preferredDirections.length > 0;
	}

	/** why: each route on a switch, crossover or flyover is judged on its own, so one cell can hold both mirrored and one-way pairs. */
	isDirectionMirrored(p: PreferredDirection): boolean {
		return this.preferredDirections.some(
			(q) => q.entry === p.exit && q.exit === p.entry,
		);
	}

	getDirectionality(): TrackDirectionality {
		if (this.preferredDirections.length === 0) return "none";
		let mirrored = 0;
		for (const p of this.preferredDirections) {
			if (this.isDirectionMirrored(p)) mirrored++;
		}
		if (mirrored === 0) return "one-way";
		if (mirrored === this.preferredDirections.length) return "bidirectional";
		return "mixed";
	}

	isBidirectional(): boolean {
		return this.getDirectionality() === "bidirectional";
	}

	hasLinkedNamedLocation(): boolean {
		return this.linkedNamedLocation !== null;
	}

	getLinkedNamedLocation(): NamedLocation | null {
		return this.linkedNamedLocation;
	}

	setLinkedNamedLocation(nl: NamedLocation | null): void {
		recordField("linkedNamedLocation", this.linkedNamedLocation, nl, (x) => {
			this.linkedNamedLocation = x;
		});
		this.linkedNamedLocation = nl;
	}

	getFound(): boolean {
		return this.found;
	}

	setFound(f: boolean): void {
		this.found = f;
	}

	private platformData(): { platform1: boolean; platform2: boolean } | null {
		const d = this.data;
		switch (d.kind) {
			case "straight":
			case "directed":
			case "buffer":
			case "signal":
			case "bridgeUnderpass":
			case "switch":
				return d;
			default:
				return null;
		}
	}

	hasPlatform(): boolean {
		const pd = this.platformData();
		return pd !== null && (pd.platform1 || pd.platform2);
	}

	getPlatform1(): boolean {
		return this.platformData()?.platform1 ?? false;
	}

	setPlatform1(val: boolean): void {
		const pd = this.platformData();
		if (!pd) return;
		recordField("platform1", pd.platform1, val, (v) => {
			pd.platform1 = v;
		});
		pd.platform1 = val;
	}

	getPlatform2(): boolean {
		return this.platformData()?.platform2 ?? false;
	}

	setPlatform2(val: boolean): void {
		const pd = this.platformData();
		if (!pd) return;
		recordField("platform2", pd.platform2, val, (v) => {
			pd.platform2 = v;
		});
		pd.platform2 = val;
	}

	platformsToString(): string {
		return `${Number(this.getPlatform1())},${Number(this.getPlatform2())}`;
	}

	hasLevelCrossing(): boolean {
		if (this.data.kind === "straight") {
			return this.data.levelCrossing;
		}
		return false;
	}

	addLevelCrossing(): void {
		this.setLevelCrossing(true);
	}

	removeLevelCrossing(): void {
		this.setLevelCrossing(false);
	}

	private setLevelCrossing(val: boolean): void {
		const d = this.data;
		if (d.kind !== "straight") return;
		recordField("levelCrossing", d.levelCrossing, val, (v) => {
			d.levelCrossing = v;
		});
		d.levelCrossing = val;
	}

	levelCrossingToString(): string {
		return `${Number(this.hasLevelCrossing())}`;
	}

	getAspect(): number {
		return this.data.kind === "signal" ? this.data.aspect : -1;
	}

	setAspect(aspect: SignalAspectValue): void {
		const d = this.data;
		if (d.kind !== "signal") return;
		recordField("aspect", d.aspect, aspect, (v) => {
			d.aspect = v;
		});
		d.aspect = aspect;
	}

	aspectToString(): string {
		return this.data.kind === "signal" ? `${this.data.aspect}` : "";
	}

	isLinked(): boolean {
		return this.otherLinkedTrack !== null;
	}

	getOtherLinkedTrack(): Track | null {
		return this.otherLinkedTrack;
	}

	setOtherLinkedTrack(t: Track | null): void {
		recordField("otherLinkedTrack", this.otherLinkedTrack, t, (x) => {
			this.otherLinkedTrack = x;
		});
		this.otherLinkedTrack = t;
	}

	removeOtherLinkedTrack(): void {
		this.setOtherLinkedTrack(null);
	}

	subtypeCode(): string {
		return subtypeToCode(this.data.kind, this.data.subtype);
	}

	kindLabel(): string {
		return kindToLabel(this.data.kind);
	}

	private otherLinkedTrackToString(): string {
		const other = this.otherLinkedTrack;
		if (!other) return "";
		return `LinkedTrack,${other.subtypeCode()},${other.locationToString()},${this.mainSpeedLengthToString()}`;
	}

	private otherLinkedTrackToSaveString(): string {
		const other = this.otherLinkedTrack;
		if (!other) return "";
		return `${other.subtypeCode()},${other.locationToString()},${other.getTrackMainSpeed()},${other.getTrackMainLength()}`;
	}

	private escapeCSV(s: string): string {
		if (/[,\\\n\r\t]/.test(s)) {
			return s
				.replace(/\\/g, "\\\\")
				.replace(/,/g, "\\,")
				.replace(/\n/g, "\\n")
				.replace(/\r/g, "\\r")
				.replace(/\t/g, "\\t");
		}
		return s;
	}

	private serializeFieldGroups(): string[] {
		const groups: string[] = [];

		// why: the save format writes a signal's aspect before its coordinates.
		if (this.data.kind === "signal") {
			groups.push(`${this.data.aspect}`);
		}

		groups.push(
			`${this.locationToString()},${this.getTrackMainSpeed()},${this.getTrackMainLength()}`,
		);

		if (hasSecondaryPath(this.data.kind)) {
			groups.push(
				`${this.getTrackSecondarySpeed()},${this.getTrackSecondaryLength()}`,
			);
		}

		if (supportsPlatforms(this.data.kind)) {
			groups.push(this.platformsToString());
		}

		if (supportsLevelCrossing(this.data.kind)) {
			groups.push(this.levelCrossingToString());
		}

		if (this.data.kind === "linked") {
			if (this.isLinked()) {
				groups.push(`1,${this.otherLinkedTrackToSaveString()}`);
			} else {
				groups.push("0");
			}
		}

		return groups;
	}

	override toString(): string {
		const parts = [
			`${this.kindLabel()},${this.subtypeCode()}`,
			...this.serializeFieldGroups(),
		];

		// why: toString names the partner as LinkedTrack,… while the save string uses the partner's short code.
		if (this.data.kind === "linked" && this.isLinked()) {
			const linkIdx = parts.length - 1;
			parts[linkIdx] = `1,${this.otherLinkedTrackToString()}`;
		}

		const txt = this.getText();
		if (txt) {
			parts.push(txt.toString());
		}

		return parts.join(",");
	}

	toSaveString(): string {
		const parts = [this.subtypeCode(), ...this.serializeFieldGroups()];

		const txt = this.getText();
		if (txt) {
			parts.push(this.escapeCSV(txt.getReadableText()));
		}

		return parts.join(",");
	}
}
