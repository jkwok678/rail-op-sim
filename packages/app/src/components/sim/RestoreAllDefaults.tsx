import { DEFAULT_MAIN_LENGTH, DEFAULT_MAIN_SPEED } from "@rail-op-sim/shared";
import { Button } from "#/components/ui/button";
import { placement } from "#/editor/placement";
import { useReplacePromptStore } from "#/store/replace-prompt-store";

async function restoreAllDefaults(): Promise<void> {
	const confirmed = await useReplacePromptStore.getState().ask(
		{
			title: "Restore all defaults?",
			confirm: "Restore all defaults",
			description: `Every track in the railway goes back to ${DEFAULT_MAIN_SPEED} km/h and ${DEFAULT_MAIN_LENGTH} m, including track out of view. Directions stay as they are. Undo brings the old values back.`,
			atStake: { railway: null, timetable: null, session: null },
		},
		"dialog",
	);
	if (confirmed) placement.current?.restoreAllDefaults();
}

export function RestoreAllDefaults() {
	return (
		<div className="mt-3 border-t border-border pt-3">
			<div className="mb-1.5 font-medium">Whole railway</div>
			<Button
				variant="outline"
				size="xs"
				onClick={() => void restoreAllDefaults()}
			>
				Restore all defaults
			</Button>
		</div>
	);
}
