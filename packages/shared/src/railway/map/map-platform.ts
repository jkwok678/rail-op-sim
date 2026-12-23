import type { Platform } from "../enums";
import { type PlatformSlots, platformSlots } from "../track/platform-slots";
import type { Track } from "../track/track";
import type { Map_ } from "./map";
import { linkNewElementToText } from "./map-text-linking";

const NAMED_LOCATION_BLOCKED_KINDS = new Set([
	"straight",
	"directed",
	"buffer",
	"signal",
]);

function slotFor(t: Track, side: Platform): keyof PlatformSlots | null {
	const { kind, subtype } = t.data;
	if (kind === "straight" && t.hasLevelCrossing()) return null;
	if (NAMED_LOCATION_BLOCKED_KINDS.has(kind) && t.hasLinkedNamedLocation()) {
		return null;
	}

	const slots = platformSlots(subtype);
	if (slots?.platform1 === side) return "platform1";
	if (slots?.platform2 === side) return "platform2";
	return null;
}

/** why: false for a side that already has its platform, unlike addPlatform, which then looks for a name again. */
export function checkCanAddPlatform(
	map: Map_,
	side: Platform,
	x: number,
	y: number,
): boolean {
	const t = map.getTrackAt(x, y);
	const slot = t && slotFor(t, side);
	if (!slot) return false;
	return slot === "platform1" ? !t.getPlatform1() : !t.getPlatform2();
}

export function addPlatform(
	map: Map_,
	side: Platform,
	locationX: number,
	locationY: number,
): void {
	const t = map.getTrackAt(locationX, locationY);
	const slot = t && slotFor(t, side);
	if (!slot) return;

	const alreadyNamed = t.hasPlatform() && t.getNamed();

	if (slot === "platform1") t.setPlatform1(true);
	else t.setPlatform2(true);

	// why: a second face on a named platform must not take the name of the station beside it.
	if (!alreadyNamed) linkNewElementToText(map, locationX, locationY);
}

export function addLevelCrossing(
	map: Map_,
	locationX: number,
	locationY: number,
): void {
	const t = map.getTrackAt(locationX, locationY);
	if (t?.data.kind !== "straight") return;

	if (
		!(t.hasPlatform() || t.hasLevelCrossing() || t.hasLinkedNamedLocation())
	) {
		t.addLevelCrossing();
	}
}

export function removePlatform(map: Map_, x: number, y: number): boolean {
	const t = map.getTrackAt(x, y);
	if (!t?.hasPlatform()) return false;
	t.setPlatform1(false);
	t.setPlatform2(false);
	// why: bridge and underpass names are not platform-gated, so clearing platforms leaves their label.
	const label = t.data.kind === "bridgeUnderpass" ? null : t.getText();
	if (label) {
		t.setText(null);
		map.deleteTextIfUnused(label);
	}
	return true;
}

export function removeLevelCrossing(map: Map_, x: number, y: number): boolean {
	const t = map.getTrackAt(x, y);
	if (!t?.hasLevelCrossing()) return false;
	t.removeLevelCrossing();
	return true;
}
