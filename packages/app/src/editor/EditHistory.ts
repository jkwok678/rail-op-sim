import type { EffectEntry } from "@rail-op-sim/shared";

// why: a long session must not grow the stack without bound.
const DEFAULT_HISTORY_LIMIT = 100;

/**
 * why: the track layer's targeted update cannot express the Set/Unset sprite
 * swap that naming and portal pairing cause, so a command records a full
 * re-sync of the layers the forward edit already refreshed.
 */
export interface RefreshFlags {
	track?: boolean;
	element?: boolean;
	text?: boolean;
	picture?: boolean;
	direction?: boolean;
	linkHighlight?: boolean;
	trackColor?: boolean;
	/** why: the toolbar and footer read a connectivity summary that is not a layer. */
	status?: boolean;
}

export interface EditCommand {
	/** why: tooltips lowercase this, so the stored string is the user-facing name. */
	label: string;
	entries: EffectEntry[];
	refresh: RefreshFlags;
}

/** why: the store mirrors a plain snapshot, not the stack. */
export interface HistoryState {
	canUndo: boolean;
	canRedo: boolean;
	undoLabel: string | null;
	redoLabel: string | null;
}

/**
 * why: a command carries the journal entries that invert it, so the history
 * stays the size of the edit and free of pixi and of the map, which is what
 * lets it be unit-tested on its own.
 */
export class EditHistory {
	private past: EditCommand[] = [];
	private future: EditCommand[] = [];

	constructor(private readonly limit: number = DEFAULT_HISTORY_LIMIT) {}

	push(command: EditCommand): void {
		this.past.push(command);
		if (this.past.length > this.limit) this.past.shift();
		this.future = [];
	}

	undo(): EditCommand | null {
		const command = this.past.pop();
		if (!command) return null;
		this.future.push(command);
		return command;
	}

	redo(): EditCommand | null {
		const command = this.future.pop();
		if (!command) return null;
		this.past.push(command);
		return command;
	}

	/**
	 * why: a file load replaces the document, and clearAll is not invertible
	 * from a delta, so the steps that built the previous map are dropped.
	 */
	clear(): void {
		this.past = [];
		this.future = [];
	}

	getState(): HistoryState {
		return {
			canUndo: this.past.length > 0,
			canRedo: this.future.length > 0,
			undoLabel: this.past[this.past.length - 1]?.label ?? null,
			redoLabel: this.future[this.future.length - 1]?.label ?? null,
		};
	}
}
