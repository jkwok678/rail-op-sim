import { Platform } from "../enums";
import type { TrackSubtypeName } from "./track-data";

export type PlatformSlots = {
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

export function platformSlots(subtype: TrackSubtypeName): PlatformSlots | null {
	return PLATFORM_SLOTS_BY_SUBTYPE[subtype] ?? null;
}
