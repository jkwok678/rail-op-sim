import type {
	CommandResult,
	LogLine,
	SerializedMap,
	SimCommand,
	SimView,
	Timetable,
	TrainTimetableRow,
} from "@rail-op-sim/shared";

/**
 * why: the engine only sees a {@link SimTransport} of plain data, so the same
 * messages work over a worker today and a socket later.
 */

export type HostToEngine =
	| { type: "load"; map: SerializedMap; timetable: Timetable }
	| { type: "command"; id: number; cmd: SimCommand }
	| { type: "dispose" };

export type EngineToHost =
	| { type: "ready" }
	| { type: "state_update"; view: SimView }
	| { type: "log"; lines: LogLine[] }
	/** why: only trains whose working is new or changed, so a steady panel is not resent its rows. */
	| { type: "timetables"; rows: Record<number, TrainTimetableRow[]> }
	| { type: "command_result"; id: number; result: CommandResult }
	/**
	 * why: the engine has dropped its state and will answer nothing more. A
	 * refused command stays a `command_result` with `ok: false`.
	 */
	| { type: "error"; message: string };

export interface SimTransport<In, Out> {
	send(message: Out): void;
	onMessage(handler: (message: In) => void): () => void;
	/**
	 * why: the connection itself failing is distinct from an `error` message,
	 * which the engine sends while still working.
	 */
	onError(handler: (message: string) => void): () => void;
	close(): void;
}

/** why: the engine end parses what arrives, so it accepts messages before they are known to be `HostToEngine`. */
export type EngineTransport = SimTransport<unknown, EngineToHost>;
export type HostTransport = SimTransport<EngineToHost, HostToEngine>;
