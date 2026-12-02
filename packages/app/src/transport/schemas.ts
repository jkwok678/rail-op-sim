import {
	type CommandResult,
	type Counters,
	type LogLine,
	parseSerializedMap,
	parseTimetable,
	type SimView,
	type TrainTimetableRow,
	type TrainView,
} from "@rail-op-sim/shared";
import { z } from "zod";
import type { EngineToHost, HostToEngine } from "./types";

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

export const hostToEngineSchema = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("load"),
		map: parsedBy(parseSerializedMap),
		timetable: parsedBy(parseTimetable),
	}),
	z.object({ type: z.literal("command"), id: z.number(), cmd: simCommand }),
	z.object({ type: z.literal("dispose") }),
]) satisfies z.ZodType<HostToEngine>;

const viewSeg = z.object({
	gx: z.number(),
	gy: z.number(),
	entry: z.number(),
	exit: z.number(),
	from: z.number(),
	to: z.number(),
});

const counters = z.object({
	onTimeArrivals: z.number(),
	lateArrivals: z.number(),
	earlyArrivals: z.number(),
	totLateArrMins: z.number(),
	totEarlyArrMins: z.number(),
	onTimePasses: z.number(),
	latePasses: z.number(),
	earlyPasses: z.number(),
	totLatePassMins: z.number(),
	totEarlyPassMins: z.number(),
	onTimeDeps: z.number(),
	lateDeps: z.number(),
	totLateDepMins: z.number(),
	onTimeExits: z.number(),
	lateExits: z.number(),
	earlyExits: z.number(),
	totLateExitMins: z.number(),
	totEarlyExitMins: z.number(),
	missedStops: z.number(),
	otherMissedEvents: z.number(),
	unexpectedExits: z.number(),
	incorrectExits: z.number(),
	spads: z.number(),
	crashedTrains: z.number(),
	excessLcDownMins: z.number(),
}) satisfies z.ZodType<Counters>;

const trainView = z.object({
	id: z.number(),
	headcode: z.string(),
	description: z.string(),
	status: z.enum([
		"running",
		"dwelling",
		"waiting",
		"spad",
		"crashed",
		"finished",
	]),
	wait: z
		.enum(["signal", "train", "buffers", "points", "station", "signaller"])
		.nullable(),
	speedKmh: z.number(),
	segs: z.array(viewSeg),
	next: z.string(),
	timetableIndex: z.number(),
	workingDone: z.boolean(),
	signallerControl: z.boolean(),
	signallerMode: z.enum(["stop", "move", "step"]),
	canRestoreTimetable: z.boolean(),
	followOnServiceRef: z.string().nullable(),
	reminder: z.string().nullable(),
	callingOnAllowed: z.boolean(),
}) satisfies z.ZodType<TrainView>;

const simView = z.object({
	time: z.number(),
	run: z.enum(["prestart", "running", "paused"]),
	speed: z.number(),
	signals: z.array(
		z.object({
			gx: z.number(),
			gy: z.number(),
			subtype: z.string(),
			aspect: z.number(),
			aspects: z.number(),
			callingOn: z.boolean(),
		}),
	),
	points: z.array(
		z.object({
			gx: z.number(),
			gy: z.number(),
			subtype: z.string(),
			a: z.number(),
			b: z.number(),
		}),
	),
	levelCrossings: z.array(
		z.object({
			subtype: z.string(),
			cells: z.array(cell),
			barriers: z.enum(["up", "lowering", "down", "raising"]),
		}),
	),
	routes: z.array(
		z.object({
			id: z.string(),
			kind: routeKind,
			segs: z.array(viewSeg),
		}),
	),
	pendingRoute: z
		.object({
			kind: routeKind,
			segs: z.array(viewSeg),
		})
		.nullable(),
	trains: z.array(trainView),
	counters,
}) satisfies z.ZodType<SimView>;

const logLine = z.object({
	time: z.number(),
	level: z.enum(["info", "warning", "error"]),
	text: z.string(),
}) satisfies z.ZodType<LogLine>;

const timetableRow = z.object({
	time: z.string().nullable(),
	label: z.string(),
}) satisfies z.ZodType<TrainTimetableRow>;

const commandResult = z.union([
	z.object({
		ok: z.literal(true),
		message: z.exactOptional(z.string()),
	}),
	z.object({ ok: z.literal(false), message: z.string() }),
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
	z.object({ type: z.literal("error"), message: z.string() }),
]) satisfies z.ZodType<EngineToHost>;

/** `message` as a {@link HostToEngine}, or an error describing what is wrong. */
export function parseHostMessage(
	message: unknown,
): { ok: true; message: HostToEngine } | { ok: false; error: string } {
	const result = hostToEngineSchema.safeParse(message);
	if (result.success) {
		return { ok: true, message: result.data };
	}
	return { ok: false, error: z.prettifyError(result.error) };
}
