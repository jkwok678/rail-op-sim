import type { z } from "zod";
import { SignalAspect } from "./signal-aspects";
import { isTrackKind, type TrackData, type TrackKind } from "./track-data";
import { SUBTYPE_SCHEMAS } from "./track-schema";

/** Options for constructing a new track's data. */
export interface CreateTrackDataOptions {
	platform1?: boolean;
	platform2?: boolean;
	levelCrossing?: boolean;
	/**
	 * Signal capability type (how many aspects/lights the signal supports).
	 * Only used by the `signal` kind. Defaults to {@link SignalAspect.FOUR_ASPECT}.
	 */
	aspect?: number;
}

/**
 * Build a fully-typed {@link TrackData} for a given kind and subtype, filling
 * in sensible defaults for the kind's required fields.
 *
 * This is the single, type-safe construction point for placing a track — it
 * replaces ad-hoc object literals so the per-kind required fields can never
 * drift out of sync with the {@link TrackData} union.
 *
 * @throws If `subtype` is not a recognised value for `kind`.
 */
export function createTrackData<K extends TrackKind>(
	kind: K,
	subtype: string,
	options?: CreateTrackDataOptions,
): Extract<TrackData, { kind: K }>;
export function createTrackData(
	kind: string,
	subtype: string,
	options?: CreateTrackDataOptions,
): TrackData;
export function createTrackData(
	kind: string,
	subtype: string,
	options: CreateTrackDataOptions = {},
): TrackData {
	if (!isTrackKind(kind)) {
		throw new Error(`Unknown track kind: ${kind}`);
	}
	const {
		platform1 = false,
		platform2 = false,
		levelCrossing = false,
		aspect = SignalAspect.FOUR_ASPECT,
	} = options;

	switch (kind) {
		case "straight":
			return {
				kind: "straight",
				subtype: parseSubtype(SUBTYPE_SCHEMAS.straight, kind, subtype),
				platform1,
				platform2,
				levelCrossing,
			};
		case "directed":
			return {
				kind: "directed",
				subtype: parseSubtype(SUBTYPE_SCHEMAS.directed, kind, subtype),
				platform1,
				platform2,
			};
		case "curved":
			return {
				kind: "curved",
				subtype: parseSubtype(SUBTYPE_SCHEMAS.curved, kind, subtype),
			};
		case "linked":
			return {
				kind: "linked",
				subtype: parseSubtype(SUBTYPE_SCHEMAS.linked, kind, subtype),
			};
		case "exit":
			return {
				kind: "exit",
				subtype: parseSubtype(SUBTYPE_SCHEMAS.exit, kind, subtype),
			};
		case "buffer":
			return {
				kind: "buffer",
				subtype: parseSubtype(SUBTYPE_SCHEMAS.buffer, kind, subtype),
				platform1,
				platform2,
			};
		case "signal":
			return {
				kind: "signal",
				subtype: parseSubtype(SUBTYPE_SCHEMAS.signal, kind, subtype),
				aspect,
				platform1,
				platform2,
			};
		case "bridgeUnderpass":
			return {
				kind: "bridgeUnderpass",
				subtype: parseSubtype(SUBTYPE_SCHEMAS.bridgeUnderpass, kind, subtype),
				platform1,
				platform2,
			};
		case "switch":
			return {
				kind: "switch",
				subtype: parseSubtype(SUBTYPE_SCHEMAS.switch, kind, subtype),
				platform1,
				platform2,
			};
		case "crossover":
			return {
				kind: "crossover",
				subtype: parseSubtype(SUBTYPE_SCHEMAS.crossover, kind, subtype),
			};
		case "flyover":
			return {
				kind: "flyover",
				subtype: parseSubtype(SUBTYPE_SCHEMAS.flyover, kind, subtype),
			};
		default: {
			// Exhaustiveness guard — a new kind must be handled above.
			const _never: never = kind;
			throw new Error(`Unknown track kind: ${String(_never)}`);
		}
	}
}

function parseSubtype<T>(
	schema: z.ZodType<T>,
	kind: TrackKind,
	subtype: string,
): T {
	const result = schema.safeParse(subtype);
	if (!result.success) {
		throw new Error(
			`Invalid subtype "${subtype}" for track kind "${kind}". ` +
				`Ensure the subtype matches the kind.`,
		);
	}
	return result.data;
}
