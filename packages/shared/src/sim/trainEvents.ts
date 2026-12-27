import type { SimTime } from "../railway/timetable/time";
import type { NodeId } from "./graph";
import type { LineMark, TimedKind } from "./log";
import type { RunnerContext } from "./timetable";
import type { Train } from "./types";

export const INCIDENT_KINDS = [
	"crash",
	"derailment",
	"spad",
	"removed",
	"wrongExit",
	"unexpectedExit",
	"missedStop",
	"missedEvent",
] as const;

export type IncidentKind = (typeof INCIDENT_KINDS)[number];

interface EventBase {
	time: SimTime;
	/** why: the engine's own train, so read what is needed at once. It changes as the session runs. */
	train: Train;
}

/** why: what the log says in words, for a caller that would otherwise have to parse them back. */
export type TrainEvent = EventBase &
	(
		| {
				type: "timed";
				kind: TimedKind;
				place: string;
				booked: SimTime;
				lateMins: number;
		  }
		| {
				type: "incident";
				kind: IncidentKind;
				node: NodeId | null;
				text: string;
		  }
	);

type EventContext = Pick<RunnerContext, "state" | "log" | "onEvent">;

export function emitIncident(
	{ state, onEvent }: EventContext,
	train: Train,
	kind: IncidentKind,
	text: string,
): void {
	const node = train.segs.at(-1)?.node ?? null;
	onEvent?.({ type: "incident", time: state.time, train, kind, node, text });
}

/** why: one call for the log and the event, so an incident cannot reach the log without a caller hearing of it. */
export function reportIncident(
	ctx: EventContext,
	train: Train,
	kind: IncidentKind,
	text: string,
): void {
	ctx.log.error(ctx.state.time, text);
	emitIncident(ctx, train, kind, text);
}

const TIMED_VERB: Record<TimedKind, string> = {
	arrival: "arrived at",
	pass: "passed",
	departure: "departed from",
	exit: "left railway at",
};

export function reportTimed(
	{ state, log, onEvent }: EventContext,
	train: Train,
	kind: TimedKind,
	place: string,
	booked: SimTime,
	mark: LineMark,
): void {
	const { time } = state;
	const text = `${train.headcode} ${TIMED_VERB[kind]} ${place}`;
	const lateMins = log.timed(time, booked, text, kind, mark);
	onEvent?.({ type: "timed", time, train, kind, place, booked, lateMins });
}
