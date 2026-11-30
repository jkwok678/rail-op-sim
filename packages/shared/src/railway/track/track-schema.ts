import { z } from "zod";
import {
	BridgeUnderpassType,
	BufferType,
	CrossoverType,
	CurvedType,
	DirectedType,
	ExitType,
	FlyoverType,
	LinkedType,
	SignalType,
	StraightType,
	SwitchType,
} from "../enums";
import type { TrackData, TrackKind } from "./track-data";

/** why: one enum schema per kind, shared by the map-file schema and `createTrackData`, so a subtype string is narrowed rather than cast. */
export const SUBTYPE_SCHEMAS = {
	straight: z.enum(StraightType),
	directed: z.enum(DirectedType),
	curved: z.enum(CurvedType),
	linked: z.enum(LinkedType),
	exit: z.enum(ExitType),
	buffer: z.enum(BufferType),
	signal: z.enum(SignalType),
	bridgeUnderpass: z.enum(BridgeUnderpassType),
	switch: z.enum(SwitchType),
	crossover: z.enum(CrossoverType),
	flyover: z.enum(FlyoverType),
} satisfies Record<TrackKind, z.ZodType>;

export type SubtypeOf<K extends TrackKind> = z.output<
	(typeof SUBTYPE_SCHEMAS)[K]
>;

const platforms = { platform1: z.boolean(), platform2: z.boolean() };

/** why: a map file is untrusted; checking each track here is what lets `deserializeMap` take its `TrackData` as-is. */
export const trackDataSchema = z.discriminatedUnion("kind", [
	z.object({
		kind: z.literal("straight"),
		subtype: SUBTYPE_SCHEMAS.straight,
		...platforms,
		levelCrossing: z.boolean(),
	}),
	z.object({
		kind: z.literal("directed"),
		subtype: SUBTYPE_SCHEMAS.directed,
		...platforms,
	}),
	z.object({ kind: z.literal("curved"), subtype: SUBTYPE_SCHEMAS.curved }),
	z.object({ kind: z.literal("linked"), subtype: SUBTYPE_SCHEMAS.linked }),
	z.object({ kind: z.literal("exit"), subtype: SUBTYPE_SCHEMAS.exit }),
	z.object({
		kind: z.literal("buffer"),
		subtype: SUBTYPE_SCHEMAS.buffer,
		...platforms,
	}),
	z.object({
		kind: z.literal("signal"),
		subtype: SUBTYPE_SCHEMAS.signal,
		aspect: z.number(),
		...platforms,
	}),
	z.object({
		kind: z.literal("bridgeUnderpass"),
		subtype: SUBTYPE_SCHEMAS.bridgeUnderpass,
		...platforms,
	}),
	z.object({
		kind: z.literal("switch"),
		subtype: SUBTYPE_SCHEMAS.switch,
		...platforms,
	}),
	z.object({
		kind: z.literal("crossover"),
		subtype: SUBTYPE_SCHEMAS.crossover,
	}),
	z.object({ kind: z.literal("flyover"), subtype: SUBTYPE_SCHEMAS.flyover }),
]) satisfies z.ZodType<TrackData>;
