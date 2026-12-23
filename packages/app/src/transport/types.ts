import type {
	CommandResult,
	EngineSnapshot,
	LogLine,
	SerializedMap,
	SimCommand,
	SimView,
	SimViewChanges,
	Timetable,
	TrainTimetableRow,
} from "@rail-op-sim/shared";

/**
 * why: the engine only sees a {@link SimTransport} of plain data, so the same
 * messages work over a worker today and a socket later.
 */

export type HostToEngine =
	| {
			type: "load";
			map: SerializedMap;
			timetable: Timetable;
			/** why: present when resuming a saved session rather than starting a new one. */
			snapshot?: EngineSnapshot | undefined;
	  }
	| { type: "command"; id: number; cmd: SimCommand }
	/** why: snapshots are only sent now and then, and a save the user asks for must not be seconds old. Answered with a `command_result` once the snapshot is sent. */
	| { type: "requestSnapshot"; id: number }
	/** why: the page keeps only the latest lines of the log, so a file of it asks the engine for all it has. Answered with a `full_log`. */
	| { type: "requestLog"; id: number }
	| { type: "dispose" };

export type EngineToHost =
	| { type: "ready" }
	/** why: the whole view, sent when a session is loaded so that later `state_changes` have something to change. */
	| { type: "state_update"; view: SimView }
	/** why: most of the view sits still, so only what differs from the last message is sent. */
	| { type: "state_changes"; changes: SimViewChanges }
	| { type: "log"; lines: LogLine[] }
	/** why: only trains whose working is new or changed, so a steady panel is not resent its rows. */
	| { type: "timetables"; rows: Record<number, TrainTimetableRow[]> }
	| { type: "command_result"; id: number; result: CommandResult }
	/** why: sent now and then while the session changes, so the host can save it and resume it after a reload. */
	| { type: "snapshot"; snapshot: EngineSnapshot }
	| { type: "full_log"; id: number; lines: LogLine[]; cut: boolean }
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

export type HostTransport = SimTransport<EngineToHost, HostToEngine>;
