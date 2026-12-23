import {
	ASKING_DIALOG_PROPS,
	ReplaceWorkPrompt,
	useAskingIn,
} from "#/components/sim/ReplaceWorkPrompt";
import { Dialog, DialogContent } from "#/components/ui/dialog";
import { useReturnFocus } from "#/hooks/useReturnFocus";
import { useReplacePromptStore } from "#/store/replace-prompt-store";

/** why: for the footer buttons and hotkeys, which have no dialog of their own to ask in. */
export function ReplaceWorkDialog() {
	const open = useAskingIn("dialog");
	const answer = useReplacePromptStore((s) => s.answer);
	const returnFocus = useReturnFocus();

	return (
		<Dialog open={open} onOpenChange={(next) => !next && answer(false)}>
			<DialogContent
				{...ASKING_DIALOG_PROPS}
				className="sm:max-w-md"
				// why: Escape must close this dialog and stop, not also run the editor's Escape cascade.
				onEscapeKeyDown={(e) => e.stopPropagation()}
				{...returnFocus}
			>
				<ReplaceWorkPrompt />
			</DialogContent>
		</Dialog>
	);
}
