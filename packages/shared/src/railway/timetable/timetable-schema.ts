import { z } from "zod";
import { entriesOf, withEntries } from "./entries";
import { SERIALIZED_TIMETABLE_VERSION } from "./serialization";
import { parseSimTime, type SimTime } from "./time";
import type { Action, Timetable } from "./types";

/** why: its own class so callers can tell a bad timetable file from a bug. */
export class InvalidTimetableError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "InvalidTimetableError";
	}
}

/** why: "missing" reads better than zod's "expected string, received undefined" for a field left out of a hand-written file. */
function expected(what: string) {
	return (issue: { input?: unknown }) =>
		issue.input === undefined ? "missing" : `expected ${what}`;
}

const text = z.string({ error: expected("text") });
const num = z.number({ error: expected("a number") });
const flag = z.boolean({ error: expected("true or false") });
const ref = text;

/** why: times are stored as seconds, but clock text is accepted so a file can be hand-edited. */
const simTime = z.union(
	[
		z.number().nonnegative({ error: "must not be negative" }),
		z.string().transform((value, ctx): SimTime => {
			try {
				return parseSimTime(value);
			} catch {
				ctx.addIssue({ code: "custom", message: "expected a clock time" });
				return z.NEVER;
			}
		}),
	],
	{
		error: (issue) =>
			typeof issue.input === "string"
				? "expected a clock time (HH:MM or HH:MM:SS)"
				: expected("a clock time or a number of seconds")(issue),
	},
);

const cell = z.object({ gx: num, gy: num }, { error: expected("a grid cell") });

const warning = { warning: z.exactOptional(flag) };

function action<K extends Action["kind"], S extends z.ZodRawShape>(
	kind: K,
	shape: S,
) {
	return z.object({ kind: z.literal(kind), ...warning, ...shape });
}

const timed = { time: simTime };

const split = {
	...timed,
	newRef: ref,
	massPercent: z.exactOptional(num),
	powerPercent: z.exactOptional(num),
};

/** why: a kind this build does not know is refused, not dropped: a service silently missing its split would validate clean and then do the wrong thing on the railway. */
const actionSchema = z.discriminatedUnion(
	"kind",
	[
		action("startNew", {
			...timed,
			rear: cell,
			front: cell,
			signallerControl: z.exactOptional(flag),
		}),
		action("startNewShuttle", {
			...timed,
			rear: cell,
			front: cell,
			otherRef: ref,
		}),
		action("startFromSplit", { ...timed, fromRef: ref }),
		action("startNewService", { ...timed, fromRef: ref }),
		action("startShuttle", { ...timed, fromRef: ref, otherRef: ref }),
		action("startFromShuttle", { ...timed, fromRef: ref }),
		action("stop", {
			location: text,
			arrive: z.exactOptional(simTime),
			depart: z.exactOptional(simTime),
			minDwellSeconds: z.exactOptional(num),
		}),
		action("pass", { ...timed, location: text }),
		action("changeDirection", timed),
		action("frontSplit", split),
		action("rearSplit", split),
		action("joinedBy", { ...timed, otherRef: ref }),
		action("changeDescription", { ...timed, description: text }),
		action("changeMaxSpeed", { ...timed, maxSpeedKmh: num }),
		action("finishNewService", { ...timed, nextRef: ref }),
		action("finishJoin", { ...timed, otherRef: ref }),
		action("finishToShuttle", { ...timed, nextRef: ref }),
		action("finishRemainHere", {}),
		action("finishExit", {
			...timed,
			exits: z.array(cell, { error: expected("a list of exits") }),
		}),
		action("finishShuttleRemainHere", { ...timed, otherRef: ref }),
		action("finishShuttleNewService", {
			...timed,
			nextRef: ref,
			otherRef: ref,
		}),
	],
	{
		error: (issue) => {
			if (!isRecord(issue.input)) return expected("an action")(issue);
			const { kind } = issue.input;
			if (kind === undefined) return "missing";
			return typeof kind === "string"
				? `"${kind}" is not a known kind`
				: "expected text";
		},
	},
) satisfies z.ZodType<Action>;

/** why: `satisfies` only proves every schema is a real action; this proves every action kind has a schema. */
type MissingKinds = Exclude<
	Action["kind"],
	z.output<typeof actionSchema>["kind"]
>;
const everyKindHasASchema: [MissingKinds] extends [never] ? true : never = true;
void everyKindHasASchema;

const serviceSchema = z.object(
	{
		ref: text,
		description: z.exactOptional(text),
		train: z.exactOptional(
			z.object(
				{
					startSpeedKmh: num,
					maxSpeedKmh: num,
					massTonnes: num,
					brakeForceTonnes: num,
					powerKw: num,
					signallerSpeedKmh: z.exactOptional(num),
				},
				{ error: expected("a train type") },
			),
		),
		actions: z.array(actionSchema, { error: expected("a list of actions") }),
		repeat: z.exactOptional(
			z.object(
				{ intervalMinutes: num, headcodeIncrement: num, count: num },
				{ error: expected("a repeat") },
			),
		),
	},
	{ error: expected("a service") },
);

const commentSchema = z.object(
	{
		text,
		// why: a comment changes nothing on the railway, so one with a bad place goes to the end and the file still opens.
		above: num.catch(Number.POSITIVE_INFINITY),
	},
	{ error: expected("a comment") },
);

const timetableSchema = z.object({
	version: z.literal(SERIALIZED_TIMETABLE_VERSION),
	title: z.exactOptional(text),
	startTime: simTime,
	services: z.array(serviceSchema, { error: expected("a list of services") }),
	comments: z.exactOptional(
		z.array(commentSchema, { error: expected("a list of comments") }),
	),
}) satisfies z.ZodType<Timetable>;

/** why: a broken file can have hundreds of bad actions; the first few say enough. */
const MAX_LISTED_ISSUES = 3;

/** why: a services list is routed to the timetable parser even when the file is not yet valid, so the error names the timetable rather than the railway. */
export function isTimetableDocument(input: unknown): boolean {
	if (!isRecord(input) || "tracks" in input) return false;
	if (timetableSchema.safeParse(input).success) return true;
	return Array.isArray(input.services);
}

/**
 * why: everything the editor and engine read is checked here, so a missing
 * field is refused at the door instead of surfacing later as an `undefined`.
 * Rules beyond shape (times in order, cross-references, the map) belong to
 * `validate.ts`, which runs on what this returns.
 */
export function parseTimetable(input: unknown): Timetable {
	// why: the version is checked first so an old or foreign file gets one clear message, not a list of every field that moved.
	if (!isRecord(input)) {
		throw new InvalidTimetableError("The file is not a timetable.");
	}
	if (input.version !== SERIALIZED_TIMETABLE_VERSION) {
		throw new InvalidTimetableError(
			`Unsupported timetable version: ${String(input.version)} (expected ${SERIALIZED_TIMETABLE_VERSION}).`,
		);
	}
	const result = timetableSchema.safeParse(input);
	if (result.success) return withEntries(result.data, entriesOf(result.data));
	const listed = result.error.issues
		.slice(0, MAX_LISTED_ISSUES)
		.map((issue) => `${describePath(issue.path, input)}: ${issue.message}`);
	const more = result.error.issues.length - listed.length;
	if (more > 0) listed.push(`…and ${more} more`);
	throw new InvalidTimetableError(
		`The file is not a valid timetable. ${listed.join("; ")}`,
	);
}

/** why: `services.3.actions.0.rear.gy` means little to someone editing a timetable; `action 1 of "1A01", rear.gy` points at the line to fix. */
function describePath(
	path: readonly PropertyKey[],
	input: Record<string, unknown>,
): string {
	const [first, serviceIndex, second, actionIndex, ...rest] = path;
	if (first !== "services" || typeof serviceIndex !== "number") {
		return path.map(String).join(".") || "the timetable";
	}
	const service = Array.isArray(input.services)
		? input.services[serviceIndex]
		: undefined;
	const name =
		isRecord(service) && typeof service.ref === "string"
			? `"${service.ref}"`
			: `service ${serviceIndex + 1}`;
	if (second === undefined) return name;
	if (second === "actions" && typeof actionIndex === "number") {
		const owner = `action ${actionIndex + 1} of ${name}`;
		return rest.length === 0
			? owner
			: `${owner}, ${rest.map(String).join(".")}`;
	}
	return `${name}, ${path.slice(2).map(String).join(".")}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
