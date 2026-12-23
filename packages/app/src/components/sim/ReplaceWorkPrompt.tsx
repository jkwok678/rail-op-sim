import { DownloadSimple } from "@phosphor-icons/react";
import { type ReactNode, useCallback, useState } from "react";
import { Button } from "#/components/ui/button";
import {
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import { saveProblem } from "#/lib/documentFile";
import { saveMap } from "#/lib/mapActions";
import { after } from "#/lib/timers";
import { saveTimetable } from "#/lib/timetableActions";
import {
	type PromptHost,
	type ReplacePrompt,
	useReplacePromptStore,
	type WorkAtStake,
} from "#/store/replace-prompt-store";

const KINDS: { key: keyof WorkAtStake; label: string }[] = [
	{ key: "railway", label: "Railway" },
	{ key: "timetable", label: "Timetable" },
	{ key: "session", label: "Operating session" },
];

const TITLE_ID = "replace-work-title";
const DESCRIPTION_ID = "replace-work-description";

/** why: the hidden step keeps its own title, so the dialog has to be told to take its name from the question instead. */
export const ASKING_DIALOG_PROPS = {
	role: "alertdialog",
	"aria-labelledby": TITLE_ID,
	"aria-describedby": DESCRIPTION_ID,
	showCloseButton: false,
} as const;

export function useAskingIn(host: PromptHost): boolean {
	return useReplacePromptStore((s) => s.open && s.host === host);
}

/** why: `dismiss` is true when it closed the question, so the dialog around it stays open: keeping your work goes back a step, not out. */
export function usePromptHost(host: PromptHost) {
	const asking = useAskingIn(host);
	const answer = useReplacePromptStore((s) => s.answer);
	return {
		dialogProps: asking ? ASKING_DIALOG_PROPS : {},
		dismiss: () => {
			if (asking) answer(false);
			return asking;
		},
	};
}

/** why: the one warning before work is replaced, so every way of replacing it says the same thing. */
export function ReplaceWorkPrompt() {
	const prompt = useReplacePromptStore((s) => s.prompt);
	const answer = useReplacePromptStore((s) => s.answer);
	const [copy, setCopy] = useState<{ of: ReplacePrompt; status: string }>();
	if (!prompt) return null;

	const { title, confirm, description, atStake } = prompt;
	const lost = KINDS.filter(({ key }) => atStake[key] !== null);
	const canSave = atStake.railway !== null || atStake.timetable !== null;

	const saveCopy = async () => {
		try {
			await Promise.all([
				atStake.railway !== null ? saveMap() : null,
				atStake.timetable !== null ? saveTimetable() : null,
			]);
			setCopy({
				of: prompt,
				status:
					"Download started. Check you have the file before you continue.",
			});
		} catch (err) {
			setCopy({ of: prompt, status: saveProblem(err) });
		}
	};

	return (
		<>
			<DialogHeader>
				<DialogTitle id={TITLE_ID}>{title}</DialogTitle>
				<DialogDescription id={DESCRIPTION_ID}>
					{description ??
						"You will lose the work below. Undo cannot bring it back, and the autosaved copy is overwritten too."}
				</DialogDescription>
			</DialogHeader>
			<ul
				aria-label="Work you will lose"
				className="grid gap-1 border border-destructive/30 bg-destructive/5 p-3 empty:hidden"
			>
				{lost.map(({ key, label }) => (
					<li key={key}>
						<span className="font-medium">{label}</span> — {atStake[key]}
					</li>
				))}
			</ul>
			{atStake.session !== null ? (
				<p className="text-muted-foreground">
					An operating session cannot be saved to a file.
				</p>
			) : null}
			<p role="status" className="text-muted-foreground empty:hidden">
				{copy?.of === prompt ? copy.status : null}
			</p>
			<DialogFooter>
				{canSave ? (
					<Button
						variant="outline"
						size="sm"
						className="sm:mr-auto"
						onClick={() => void saveCopy()}
					>
						<DownloadSimple />
						Save a copy
					</Button>
				) : null}
				<Button variant="outline" size="sm" onClick={() => answer(false)}>
					Cancel
				</Button>
				<Button variant="destructive" size="sm" onClick={() => answer(true)}>
					{confirm}
				</Button>
			</DialogFooter>
		</>
	);
}

/**
 * why: a dialog that is already open asks in place, as a step of its own,
 * instead of stacking a second one. Its content is hidden and not unmounted,
 * so files already picked are still there when the user keeps their work.
 */
export function ReplaceWorkStep({
	host,
	children,
}: {
	host: PromptHost;
	children: ReactNode;
}) {
	const asking = useAskingIn(host);

	const moveFocus = useCallback((step: HTMLDivElement | null) => {
		if (!step) return;
		const openedFrom = document.activeElement;
		step.querySelector("button")?.focus();
		return () => {
			// why: the choice is still hidden at this point, and a hidden button cannot take focus.
			after(0, () => {
				if (openedFrom instanceof HTMLElement) openedFrom.focus();
			});
		};
	}, []);

	return (
		<>
			<div className={asking ? "hidden" : "contents"}>{children}</div>
			{asking ? (
				<div ref={moveFocus} className="contents">
					<ReplaceWorkPrompt />
				</div>
			) : null}
		</>
	);
}
