import type { Platform } from "../enums";
import { platformSlots } from "../track/platform-slots";
import type { Map_ } from "./map";
import { linkNewElementToText } from "./map-text-linking";

const NAMED_LOCATION_BLOCKED_KINDS = new Set([
	"straight",
	"directed",
	"buffer",
	"signal",
]);

export function addPlatform(
	map: Map_,
	side: Platform,
	locationX: number,
	locationY: number,
): void {
	const t = map.getTrackAt(locationX, locationY);
	if (!t) return;

	const { kind, subtype } = t.data;
	if (kind === "straight" && t.hasLevelCrossing()) return;
	if (NAMED_LOCATION_BLOCKED_KINDS.has(kind) && t.hasLinkedNamedLocation()) {
		return;
	}

	const slots = platformSlots(subtype);
	if (!slots) return;

	const alreadyNamed = t.hasPlatform() && t.getNamed();

	if (slots.platform1 === side) {
		t.setPlatform1(true);
	} else if (slots.platform2 === side) {
		t.setPlatform2(true);
	} else {
		return;
	}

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
	if (t.getNamed() && t.data.kind !== "bridgeUnderpass") t.setText(null);
	return true;
}

export function removeLevelCrossing(map: Map_, x: number, y: number): boolean {
	const t = map.getTrackAt(x, y);
	if (!t?.hasLevelCrossing()) return false;
	t.removeLevelCrossing();
	return true;
}
