import {
	createPlaytestRunner,
	DISRUPTION_LEVELS,
	type DisruptionLevel,
	deserializeMap,
	INCIDENT_KINDS,
	type Incident,
	type LateEvent,
	type PlaytestCounts,
	type PlaytestProgress,
	type PlaytestReport,
	type PlaytestRunner,
	type PlaytestWindow,
	parseSerializedMap,
	parseTimetable,
	Map as RailMap,
	type RefusalSummary,
	type Score,
	type SerializedMap,
	type StuckTrain,
	type Timetable,
	type UnreachedEntry,
} from "@rail-op-sim/shared";
import { z } from "zod";
import type { Cancel } from "#/lib/timers";
import { parsedBy } from "#/transport/schemas";
import type { SimTransport } from "#/transport/types";
import type { HostClock } from "./engine-host";

/** why: 30 sim seconds per chunk yields often enough that cancel arrives promptly without excessive timer overhead. */
const CHUNK_STEPS = 30;

export interface PlaytestRunOptions {
	startTime?: number;
	durationMinutes?: number | "full";
	maxWallMs?: number | null;
	seed?: number;
	disruptions?: DisruptionLevel;
}

export type HostToPlaytest =
	| {
			type: "run";
			id: number;
			map: SerializedMap;
			timetable: Timetable;
			options?: PlaytestRunOptions;
	  }
	| { type: "cancel"; id: number }
	| { type: "dispose" };

export type PlaytestToHost =
	| { type: "progress"; id: number; progress: PlaytestProgress }
	| { type: "done"; id: number; report: PlaytestReport }
	| { type: "error"; id?: number; message: string };

const cellSchema = z.object({ gx: z.number(), gy: z.number() });

const playtestRunOptionsSchema = z.object({
	startTime: z.exactOptional(z.number()),
	durationMinutes: z.exactOptional(z.union([z.number(), z.literal("full")])),
	maxWallMs: z.exactOptional(z.number().nullable()),
	seed: z.exactOptional(z.number()),
	disruptions: z.exactOptional(z.enum(DISRUPTION_LEVELS)),
}) satisfies z.ZodType<PlaytestRunOptions>;

const hostToPlaytestSchema = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("run"),
		id: z.number(),
		map: parsedBy(parseSerializedMap),
		timetable: parsedBy(parseTimetable),
		options: z.exactOptional(playtestRunOptionsSchema),
	}),
	z.object({ type: z.literal("cancel"), id: z.number() }),
	z.object({ type: z.literal("dispose") }),
]) satisfies z.ZodType<HostToPlaytest>;

const playtestProgressSchema = z.object({
	currentTime: z.number(),
	startTime: z.number(),
	endTime: z.number(),
	fraction: z.number(),
	trainsRunning: z.number(),
	elapsedWallMs: z.number(),
}) satisfies z.ZodType<PlaytestProgress>;

const scoreSchema = z.discriminatedUnion("scored", [
	z.object({
		scored: z.literal(true),
		percent: z.number(),
		rating: z.string(),
	}),
	z.object({
		scored: z.literal(false),
		message: z.string(),
	}),
]) satisfies z.ZodType<Score>;

const playtestWindowSchema = z.object({
	startTime: z.number(),
	endTime: z.number(),
	reachedTime: z.number(),
	truncated: z.boolean(),
	aborted: z.boolean(),
}) satisfies z.ZodType<PlaytestWindow>;

const playtestCountsSchema = z.object({
	onTimeArrivals: z.number(),
	lateArrivals: z.number(),
	earlyArrivals: z.number(),
	onTimeDeps: z.number(),
	lateDeps: z.number(),
	onTimeExits: z.number(),
	lateExits: z.number(),
	earlyExits: z.number(),
	missedStops: z.number(),
	spads: z.number(),
	crashes: z.number(),
	derailments: z.number(),
	trainsStarted: z.number(),
	trainsFinished: z.number(),
	trainsRemoved: z.number(),
}) satisfies z.ZodType<PlaytestCounts>;

const lateEventSchema = z.object({
	ref: z.string(),
	headcode: z.string(),
	location: z.string(),
	booked: z.number(),
	actual: z.number(),
	lateMins: z.number(),
}) satisfies z.ZodType<LateEvent>;

const stuckTrainSchema = z.object({
	ref: z.string(),
	headcode: z.string(),
	cell: cellSchema,
	nearLocation: z.string().nullable(),
	waitReason: z.enum([
		"signal",
		"train",
		"buffers",
		"station",
		"signaller",
		"power",
		"entry",
	]),
	waitedMins: z.number(),
}) satisfies z.ZodType<StuckTrain>;

const unreachedEntrySchema = z.object({
	ref: z.string(),
	headcode: z.string(),
	status: z.enum(["pending", "running"]),
	location: z.string().nullable(),
	booked: z.number(),
}) satisfies z.ZodType<UnreachedEntry>;

const incidentSchema = z.object({
	kind: z.enum(INCIDENT_KINDS),
	time: z.number(),
	ref: z.string(),
	headcode: z.string(),
	cell: cellSchema.nullable(),
	nearLocation: z.string().nullable(),
	message: z.string(),
}) satisfies z.ZodType<Incident>;

const refusalSummarySchema = z.object({
	command: z.string(),
	count: z.number(),
}) satisfies z.ZodType<RefusalSummary>;

const playtestReportSchema = z.object({
	window: playtestWindowSchema,
	score: scoreSchema,
	incidents: z.object({ count: z.number(), items: z.array(incidentSchema) }),
	counts: playtestCountsSchema,
	worstLate: z.array(lateEventSchema),
	stuckTrains: z.array(stuckTrainSchema),
	unreached: z.object({
		count: z.number(),
		items: z.array(unreachedEntrySchema),
	}),
	topRefusals: z.array(refusalSummarySchema),
	caveat: z.string(),
}) satisfies z.ZodType<PlaytestReport>;

export const playtestToHostSchema = z.discriminatedUnion("type", [
	z.object({
		type: z.literal("progress"),
		id: z.number(),
		progress: playtestProgressSchema,
	}),
	z.object({
		type: z.literal("done"),
		id: z.number(),
		report: playtestReportSchema,
	}),
	z.object({
		type: z.literal("error"),
		id: z.exactOptional(z.number()),
		message: z.string(),
	}),
]) satisfies z.ZodType<PlaytestToHost>;

export function parseHostToPlaytest(
	message: unknown,
): { ok: true; message: HostToPlaytest } | { ok: false; error: string } {
	const result = hostToPlaytestSchema.safeParse(message);
	if (result.success) {
		return { ok: true, message: result.data };
	}
	return { ok: false, error: z.prettifyError(result.error) };
}

export function startPlaytestHost<In>(
	transport: SimTransport<In, PlaytestToHost>,
	clock: HostClock,
): void {
	let active: { id: number; runner: PlaytestRunner } | null = null;
	let timer: Cancel | null = null;

	const stopTimer = (): void => {
		timer?.();
		timer = null;
	};

	const fail = (error: unknown, id?: number): void => {
		stopTimer();
		active = null;
		const message = error instanceof Error ? error.message : String(error);
		transport.send(
			id === undefined
				? { type: "error", message }
				: { type: "error", id, message },
		);
	};

	const cancelActive = (): void => {
		if (!active) return;
		stopTimer();
		const { id, runner } = active;
		active = null;
		transport.send({ type: "done", id, report: runner.abort() });
	};

	const tick = (): void => {
		const current = active;
		if (!current) return;
		timer = null;
		try {
			const hasMore = current.runner.step(CHUNK_STEPS);
			if (hasMore) {
				timer = clock.schedule(tick, 0);
				return;
			}
			active = null;
			transport.send({
				type: "done",
				id: current.id,
				report: current.runner.finish(),
			});
		} catch (error) {
			fail(error, current.id);
		}
	};

	const handle = (message: HostToPlaytest): void => {
		switch (message.type) {
			case "run": {
				cancelActive();
				const map = new RailMap();
				deserializeMap(message.map, map);
				const runner = createPlaytestRunner(map, message.timetable, {
					...message.options,
					now: () => clock.now(),
					onProgress: (progress) => {
						transport.send({ type: "progress", id: message.id, progress });
					},
				});
				active = { id: message.id, runner };
				timer = clock.schedule(tick, 0);
				return;
			}
			case "cancel":
				if (active?.id === message.id) cancelActive();
				return;
			case "dispose":
				stopTimer();
				active = null;
				transport.close();
				return;
		}
	};

	transport.onError((message) => {
		fail(message, active?.id);
	});
	transport.onMessage((raw) => {
		const parsed = parseHostToPlaytest(raw);
		if (!parsed.ok) {
			fail(parsed.error);
			return;
		}
		try {
			handle(parsed.message);
		} catch (error) {
			fail(
				error,
				parsed.message.type === "run" ? parsed.message.id : undefined,
			);
		}
	});
}
