import { Platform } from "../enums";
import type { Track } from "../track/track";
import type { Map_ } from "./map";
import { linkNewElementToText } from "./map-text-linking";

type PlatformSlots = {
	readonly platform1: Platform | null;
	readonly platform2: Platform | null;
};

const HORIZONTAL_SLOTS: PlatformSlots = {
	platform1: Platform.UP,
	platform2: Platform.DOWN,
};
const VERTICAL_SLOTS: PlatformSlots = {
	platform1: Platform.LEFT,
	platform2: Platform.RIGHT,
};
const UP_ONLY: PlatformSlots = { platform1: Platform.UP, platform2: null };
const DOWN_ONLY: PlatformSlots = { platform1: null, platform2: Platform.DOWN };
const LEFT_ONLY: PlatformSlots = { platform1: Platform.LEFT, platform2: null };
const RIGHT_ONLY: PlatformSlots = {
	platform1: null,
	platform2: Platform.RIGHT,
};

const PLATFORM_SLOTS_BY_SUBTYPE: Record<string, PlatformSlots> = {
	STRAIGHTH: HORIZONTAL_SLOTS,
	STRAIGHTV: VERTICAL_SLOTS,
	DIRECTEDUP: VERTICAL_SLOTS,
	DIRECTEDDOWN: VERTICAL_SLOTS,
	DIRECTEDLEFT: HORIZONTAL_SLOTS,
	DIRECTEDRIGHT: HORIZONTAL_SLOTS,
	BUFFERUP: VERTICAL_SLOTS,
	BUFFERDOWN: VERTICAL_SLOTS,
	BUFFERLEFT: HORIZONTAL_SLOTS,
	BUFFERRIGHT: HORIZONTAL_SLOTS,
	SIGNALUP: VERTICAL_SLOTS,
	SIGNALDOWN: VERTICAL_SLOTS,
	SIGNALLEFT: HORIZONTAL_SLOTS,
	SIGNALRIGHT: HORIZONTAL_SLOTS,
	BRIDGE1: HORIZONTAL_SLOTS,
	UNDERPASS1: HORIZONTAL_SLOTS,
	BRIDGE2: VERTICAL_SLOTS,
	UNDERPASS2: VERTICAL_SLOTS,
	SWITCHTIGHT1: DOWN_ONLY,
	SWITCHTIGHT2: DOWN_ONLY,
	SWITCH1: DOWN_ONLY,
	SWITCH2: DOWN_ONLY,
	SWITCHTIGHT3: UP_ONLY,
	SWITCHTIGHT4: UP_ONLY,
	SWITCH3: UP_ONLY,
	SWITCH4: UP_ONLY,
	SWITCHTIGHT5: RIGHT_ONLY,
	SWITCHTIGHT7: RIGHT_ONLY,
	SWITCH5: RIGHT_ONLY,
	SWITCH7: RIGHT_ONLY,
	SWITCHTIGHT6: LEFT_ONLY,
	SWITCHTIGHT8: LEFT_ONLY,
	SWITCH6: LEFT_ONLY,
	SWITCH8: LEFT_ONLY,
};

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

	const slots = PLATFORM_SLOTS_BY_SUBTYPE[subtype];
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
	if (t.getNamed() && t.data.kind !== "bridgeUnderpass") t.setText(null);
	return true;
}

export function removeLevelCrossing(map: Map_, x: number, y: number): boolean {
	const t = map.getTrackAt(x, y);
	if (!t?.hasLevelCrossing()) return false;
	t.removeLevelCrossing();
	return true;
}
