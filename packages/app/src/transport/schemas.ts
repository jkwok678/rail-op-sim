import {
	type CommandResult,
	DISRUPTION_LEVELS,
	type EngineSnapshot,
	type LogLine,
	parseEngineSnapshot,
	parseSerializedMap,
	parseTimetable,
	type SimView,
	type SimViewChanges,
	type TrainTimetableRow,
} from "@rail-op-sim/shared";
import { z } from "zod";
import type { EngineToHost, HostToEngine } from "./types";

/** why: the map and timetable already have parsers with readable errors; wrapping them keeps one door, not two. */
export function parsedBy<T>(parse: (input: unknown) => T) {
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
	z.object({ type: z.literal("jumpClock"), minutes: z.number() }),
	z.object({ type: z.literal("acknowledge"), id: z.number() }),
	z.object({
		type: z.literal("setDelayMode"),
		mode: z.enum(DISRUPTION_LEVELS),
	}),
	z.object({
		type: z.literal("setFailureMode"),
		mode: z.enum(DISRUPTION_LEVELS),
	}),
	z.object({ type: z.literal("checkRouteStart"), at: cell, kind: routeKind }),
	z.object({
		type: z.literal("setRoute"),
		from: cell,
		to: cell,
		kind: routeKind,
		via: z.array(cell),
	}),
	z.object({ type: z.literal("setAllAutoRoutes") }),
	z.object({ type: z.literal("callOn"), at: cell }),
	z.object({
		type: z.literal("cancelRoute"),
		at: cell,
		lock: z.boolean().optional(),
	}),
	z.object({ type: z.literal("togglePoints"), at: cell }),
	z.object({ type: z.literal("toggleCrossing"), at: cell }),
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
	z.object({
		type: z.literal("setActionReminder"),
		trainId: z.number(),
		index: z.number(),
		departure: z.boolean(),
	}),
	z.object({ type: z.literal("setTrainFailureRate"), hours: z.number() }),
	z.object({ type: z.literal("repairTrain"), trainId: z.number() }),
]);

export const hostToEngineSchema = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("load"),
		map: parsedBy(parseSerializedMap),
		timetable: parsedBy(parseTimetable),
		snapshot: z.optional(parsedBy(parseEngineSnapshot)),
	}),
	z.object({ type: z.literal("command"), id: z.number(), cmd: simCommand }),
	z.object({ type: z.literal("requestSnapshot"), id: z.number() }),
	z.object({ type: z.literal("requestLog"), id: z.number() }),
	z.object({ type: z.literal("dispose") }),
]) satisfies z.ZodType<HostToEngine>;

/** why: the view streams from our own engine at frame rate; walking it every update would cost frames (PLAN.md §5), so only the envelope is checked. */
const simView = z.custom<SimView>(
	(value) => typeof value === "object" && value !== null,
	"expected a simulation view",
);

/** why: streams like the view, so it gets the same envelope check. */
const simViewChanges = z.custom<SimViewChanges>(
	(value) => typeof value === "object" && value !== null,
	"expected changes to a simulation view",
);

/** why: our own engine's state, parsed in full when it is read back from storage, so only the envelope is checked here. */
const engineSnapshot = z.custom<EngineSnapshot>(
	(value) =>
		typeof value === "object" &&
		value !== null &&
		"state" in value &&
		"log" in value,
	"expected a session snapshot",
);

const logLine = z.object({
	time: z.number(),
	level: z.enum(["info", "warning", "error"]),
	text: z.string(),
	screen: z.string().optional(),
}) satisfies z.ZodType<LogLine>;

const plainRow = z.object({
	time: z.string().nullable(),
	label: z.string(),
});

const timetableRow = z.object({
	...plainRow.shape,
	split: z.object({ arrival: plainRow, departure: plainRow }).optional(),
}) satisfies z.ZodType<TrainTimetableRow>;

const commandResult = z.union([
	z.object({
		ok: z.literal(true),
		message: z.exactOptional(z.string()),
	}),
	z.object({
		ok: z.literal(false),
		message: z.string(),
		canLock: z.exactOptional(z.literal(true)),
		announced: z.exactOptional(z.literal(true)),
	}),
]) satisfies z.ZodType<CommandResult>;

/** why: postMessage object keys are strings, even when the protocol numbers them by train id. */
function recordByTrainId<T>(row: z.ZodType<T>) {
	return z.record(z.string(), row).transform((rows, ctx): Record<number, T> => {
		const out: Record<number, T> = {};
		for (const [key, value] of Object.entries(rows)) {
			if (!/^\d+$/.test(key)) {
				ctx.addIssue({
					code: "custom",
					message: `expected a train id, received ${key}`,
				});
				return z.NEVER;
			}
			out[Number(key)] = value;
		}
		return out;
	});
}

export const engineToHostSchema = z.discriminatedUnion("type", [
	z.object({ type: z.literal("ready") }),
	z.object({ type: z.literal("state_update"), view: simView }),
	z.object({ type: z.literal("state_changes"), changes: simViewChanges }),
	z.object({ type: z.literal("log"), lines: z.array(logLine) }),
	z.object({
		type: z.literal("timetables"),
		rows: recordByTrainId(z.array(timetableRow)),
	}),
	z.object({
		type: z.literal("command_result"),
		id: z.number(),
		result: commandResult,
	}),
	z.object({ type: z.literal("snapshot"), snapshot: engineSnapshot }),
	z.object({
		type: z.literal("full_log"),
		id: z.number(),
		lines: z.array(logLine),
		cut: z.boolean(),
	}),
	z.object({ type: z.literal("error"), message: z.string() }),
]) satisfies z.ZodType<EngineToHost>;

export function parseHostMessage(
	message: unknown,
): { ok: true; message: HostToEngine } | { ok: false; error: string } {
	const result = hostToEngineSchema.safeParse(message);
	if (result.success) {
		return { ok: true, message: result.data };
	}
	return { ok: false, error: z.prettifyError(result.error) };
}
