import {
	createTrackData,
	isOneOf,
	type Map as Map_,
	ParapetType,
	Platform,
	type SignalAspectValue,
	type TrackKind,
} from "@rail-op-sim/shared";
import { debugLog } from "#/lib/debugLogger";
import {
	type AddKind,
	type ElementKind,
	isTrackKind,
} from "#/store/editor-store";

export interface Piece {
	kind: AddKind;
	subtype: string;
	/** why: read only for a signal. */
	aspect: SignalAspectValue;
}

const PLATFORM_SIDES: Readonly<Partial<Record<string, Platform>>> = {
	PLATFORM_LEFT_SET: Platform.LEFT,
	PLATFORM_RIGHT_SET: Platform.RIGHT,
	PLATFORM_UP_SET: Platform.UP,
	PLATFORM_DOWN_SET: Platform.DOWN,
};

const PARAPET_TYPES: readonly ParapetType[] = Object.values(ParapetType);

function platformSubtypeToSide(subtype: string): Platform | null {
	return Object.hasOwn(PLATFORM_SIDES, subtype)
		? (PLATFORM_SIDES[subtype] ?? null)
		: null;
}

/** why: throws where a different track, or a piece that is not track, already stands. */
export function placeTrackPiece(
	map: Map_,
	kind: TrackKind,
	{ subtype, aspect }: Piece,
	gx: number,
	gy: number,
): void {
	const options = kind === "signal" ? { aspect } : undefined;
	map.addTrack(createTrackData(kind, subtype, options), gx, gy);
}

export function placeElementPiece(
	map: Map_,
	kind: ElementKind,
	subtype: string,
	gx: number,
	gy: number,
): void {
	switch (kind) {
		case "namedLocation":
			map.createAddNamedLocation(gx, gy);
			debugLog("placement", `createAddNamedLocation at (${gx},${gy})`);
			break;
		case "concourse":
			map.createAddConcourse(gx, gy);
			debugLog("placement", `createAddConcourse at (${gx},${gy})`);
			break;
		case "parapet":
			if (isOneOf(PARAPET_TYPES, subtype)) {
				map.createAddParapet(subtype, gx, gy);
				debugLog(
					"placement",
					`createAddParapet type=${subtype} at (${gx},${gy})`,
				);
			}
			break;
		case "platform": {
			const side = platformSubtypeToSide(subtype);
			if (side !== null) {
				map.addPlatform(side, gx, gy);
				debugLog("placement", `addPlatform side=${side} at (${gx},${gy})`);
			}
			break;
		}
		case "levelCrossing":
			map.addLevelCrossing(gx, gy);
			debugLog("placement", `addLevelCrossing at (${gx},${gy})`);
			break;
	}
}

function hasRoomFor(map: Map_, piece: Piece, gx: number, gy: number): boolean {
	switch (piece.kind) {
		case "namedLocation":
			return map.checkCanAddNamedLocation(gx, gy);
		case "platform": {
			const side = platformSubtypeToSide(piece.subtype);
			return side !== null && map.checkCanAddPlatform(side, gx, gy);
		}
		case "levelCrossing":
			// why: as in RailOS, an area is never filled with crossings.
			return false;
		default:
			return !map.hasElementAt(gx, gy);
	}
}

/** why: asks first, because placing on an occupied cell can still give the piece there a neighbour's name. */
export function placePieceIfRoom(
	map: Map_,
	piece: Piece,
	gx: number,
	gy: number,
): boolean {
	if (!hasRoomFor(map, piece, gx, gy)) return false;
	const { kind, subtype } = piece;
	if (isTrackKind(kind)) placeTrackPiece(map, kind, piece, gx, gy);
	else placeElementPiece(map, kind, subtype, gx, gy);
	return true;
}
