import {
	hasErrors,
	type RepeatGroup,
	repeatGroup,
	type Service,
} from "@rail-op-sim/shared";
import { useId, useRef, useState } from "react";
import { Button } from "#/components/ui/button";
import { placement } from "#/editor/placement";
import { useChanged } from "#/hooks/useChanged";
import { useTimetableStore } from "#/store/timetable-store";

function refusalOf(
	group: RepeatGroup | null,
	hasProblems: boolean,
): string | null {
	if (!group) return "This service does not repeat";
	if (hasProblems) {
		return "Fix the timetable's problems before expanding repeats";
	}
	if (group.mismatch) {
		return `${group.mismatch.ref} is linked to these repeats but does not repeat in the same way`;
	}
	return null;
}

function outcomeOf(ref: string, { services, total }: RepeatGroup): string {
	const linked = services.length - 1;
	const others =
		linked === 0
			? ""
			: ` and ${linked} linked service${linked === 1 ? "" : "s"}`;
	return `${ref}${others} will become ${total} services.`;
}

export function ExpandRepeats({ service }: { service: Service }) {
	const timetable = useTimetableStore((s) => s.timetable);
	const hasProblems = useTimetableStore((s) => hasErrors(s.issues));
	const expandRepeats = useTimetableStore((s) => s.expandRepeats);
	const map = placement.current?.map ?? null;
	const questionId = useId();
	const button = useRef<HTMLButtonElement>(null);
	const [asking, setAsking] = useState(false);
	// why: the question counts this service's runs, so it does not carry over to another.
	if (useChanged(service)) setAsking(false);

	const group = repeatGroup(timetable, service.ref);
	const refusal = refusalOf(group, hasProblems);
	const hint =
		refusal ??
		"Make each run of this service, and of the services linked to it, a service of its own";

	return (
		<>
			{/* why: a disabled button ignores the pointer, so its own title would never show. */}
			<span title={hint}>
				<Button
					ref={button}
					variant="outline"
					size="xs"
					title={hint}
					disabled={refusal !== null}
					aria-expanded={asking}
					onClick={() => setAsking(!asking)}
				>
					Expand repeats
				</Button>
			</span>
			{asking && group && refusal === null ? (
				<div className="flex basis-full items-center gap-1.5">
					<p
						id={questionId}
						role="status"
						className="flex-1 text-[10px] text-muted-foreground"
					>
						{outcomeOf(service.ref, group)}
					</p>
					<Button
						variant="outline"
						size="xs"
						onClick={() => {
							setAsking(false);
							button.current?.focus();
						}}
					>
						Cancel
					</Button>
					<Button
						variant="outline"
						size="xs"
						title="Undo brings the repeats back"
						aria-describedby={questionId}
						onClick={() => expandRepeats(service.ref, map)}
					>
						Expand
					</Button>
				</div>
			) : null}
		</>
	);
}
