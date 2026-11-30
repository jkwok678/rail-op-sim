import { parseSerializedMap, parseTimetable } from "@rail-op-sim/shared";
import { z } from "zod";
import type { HostToEngine } from "./types";

/** why: the map and timetable already have parsers with readable errors; wrapping them keeps one door, not two. */
function parsedBy<T>(parse: (input: unknown) => T) {
	return z.unknown().transform((input, ctx): T => {
		try {
			return parse(input);
		} catch (err) {
			ctx.addIssue({
				code: "custom",
				message: err instanceof Error ? err.message : String(err),
			});
			return z.NEVER;
		}
	});
}

const cell = z.object({ gx: z.number(), gy: z.number() });
const routeKind = z.enum(["auto", "preferred", "unrestricted"]);

const simCommand = z.discriminatedUnion("type", [
	z.object({ type: z.literal("run") }),
	z.object({ type: z.literal("pause") }),
	z.object({ type: z.literal("setSpeed"), speed: z.number() }),
	z.object({ type: z.literal("checkRouteStart"), at: cell, kind: routeKind }),
	z.object({
		type: z.literal("setRoute"),
		from: cell,
		to: cell,
		kind: routeKind,
	}),
	z.object({ type: z.literal("setAllAutoRoutes") }),
	z.object({ type: z.literal("callOn"), at: cell }),
	z.object({ type: z.literal("cancelRoute"), at: cell }),
	z.object({ type: z.literal("togglePoints"), at: cell }),
	z.object({ type: z.literal("takeControl"), trainId: z.number() }),
	z.object({ type: z.literal("restoreTimetable"), trainId: z.number() }),
	z.object({ type: z.literal("moveForwards"), trainId: z.number() }),
	z.object({ type: z.literal("stop"), trainId: z.number() }),
	z.object({ type: z.literal("changeDirection"), trainId: z.number() }),
	z.object({ type: z.literal("stepForward"), trainId: z.number() }),
	z.object({ type: z.literal("passRed"), trainId: z.number() }),
	z.object({ type: z.literal("removeTrain"), trainId: z.number() }),
	z.object({ type: z.literal("signallerJoin"), trainId: z.number() }),
	z.object({
		type: z.literal("skipActions"),
		trainId: z.number(),
		toIndex: z.number(),
	}),
	z.object({
		type: z.literal("becomeNewService"),
		trainId: z.number(),
	}),
	z.object({
		type: z.literal("setReminder"),
		trainId: z.number(),
		reminder: z.string().nullable(),
	}),
]);

const hostToEngine = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("load"),
		map: parsedBy(parseSerializedMap),
		timetable: parsedBy(parseTimetable),
	}),
	z.object({ type: z.literal("command"), id: z.number(), cmd: simCommand }),
	z.object({ type: z.literal("dispose") }),
]);

/** `message` as a {@link HostToEngine}, or an error describing what is wrong. */
export function parseHostMessage(
	message: unknown,
): { ok: true; message: HostToEngine } | { ok: false; error: string } {
	const result = hostToEngine.safeParse(message);
	if (result.success) {
		return { ok: true, message: result.data };
	}
	return { ok: false, error: z.prettifyError(result.error) };
}
