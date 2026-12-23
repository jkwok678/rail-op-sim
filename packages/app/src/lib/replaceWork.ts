import { formatSimTime } from "@rail-op-sim/shared";
import { placement } from "#/editor/placement";
import { applyLoadedMap } from "#/lib/mapActions";
import type { LoadedMapFile } from "#/lib/mapFile";
import { plural } from "#/lib/plural";
import { applyLoadedTimetable } from "#/lib/timetableActions";
import type { LoadedTimetableFile } from "#/lib/timetableFile";
import { startedSession, useModeStore } from "#/store/mode-store";
import {
	type PromptHost,
	useReplacePromptStore,
	type WorkAtStake,
} from "#/store/replace-prompt-store";
import { useTimetableStore } from "#/store/timetable-store";
import { endTutorial } from "#/store/tutorial-store";
import { useWelcomeStore } from "#/store/welcome-store";

/**
 * why: replacing a document drops the undo history and the autosave follows a
 * second later, so nothing brings the old one back. Every new, clear, open
 * and import goes through `replaceWork`, which asks first. Calling
 * `applyLoadedMap` or `applyLoadedTimetable` directly skips that question.
 */

export interface Replacement {
	title: string;
	confirm: string;
	/** why: a document left out is kept as it is, and is not listed as lost. */
	railway?: LoadedMapFile;
	timetable?: LoadedTimetableFile;
}

/** why: `problem` is why the new timetable cannot be operated; the documents are in the editor either way. */
export type ReplaceResult =
	| { replaced: false }
	| { replaced: true; problem: string | null };

function listOf(counts: readonly [number, string][]): string | null {
	const parts = counts
		.filter(([n]) => n > 0)
		.map(([n, word]) => plural(n, word));
	return parts.length > 0 ? parts.join(", ") : null;
}

function railwayAtStake(): string | null {
	const map = placement.current?.map;
	if (!map) return null;
	const others =
		map.getNamedLocationList().length +
		map.getConcourseList().length +
		map.getParapetList().length;
	const counts: [number, string][] = [
		[map.getTotalTrack(), "track element"],
		[others, "other element"],
		[map.getTextList().length, "label"],
		[map.getPictures().length, "picture"],
	];
	return listOf(counts);
}

function timetableAtStake(): string | null {
	const { services, comments = [] } = useTimetableStore.getState().timetable;
	return listOf([
		[services.length, "service"],
		[comments.length, "comment"],
	]);
}

/** why: a saved session still on offer to resume is lost just as a live one is. */
function sessionAtStake(): string | null {
	const session =
		startedSession() ?? useWelcomeStore.getState().resume?.operate?.state;
	if (!session || session.run === "prestart") return null;
	return `at ${formatSimTime(session.time, true)}`;
}

function workAtStake({ railway, timetable }: Replacement): WorkAtStake {
	return {
		railway: railway ? railwayAtStake() : null,
		timetable: timetable ? timetableAtStake() : null,
		session: sessionAtStake(),
	};
}

/** why: railway first, so the timetable is validated against the railway it lands on. */
export async function replaceWork(
	replacement: Replacement,
	host: PromptHost = "dialog",
): Promise<ReplaceResult> {
	const { title, confirm, railway, timetable } = replacement;
	if (railway && !placement.current) return { replaced: false };

	const atStake = workAtStake(replacement);
	const loses = Object.values(atStake).some((lost) => lost !== null);
	if (
		loses &&
		!(await useReplacePromptStore
			.getState()
			.ask({ title, confirm, atStake }, host))
	) {
		return { replaced: false };
	}

	// why: a session still on offer to resume was run on documents that are now gone.
	useWelcomeStore.setState({ resume: null });
	// why: a tutorial teaches on the documents being replaced, and in railway mode the mode does not change to end it.
	endTutorial();
	const { mode, setMode } = useModeStore.getState();
	// why: a running session would be stranded on documents that are gone, and the prompt has already named it.
	if (mode === "operate") setMode("railway", { discardSession: true });
	if (railway) applyLoadedMap(railway);
	return {
		replaced: true,
		problem: timetable ? applyLoadedTimetable(timetable) : null,
	};
}
