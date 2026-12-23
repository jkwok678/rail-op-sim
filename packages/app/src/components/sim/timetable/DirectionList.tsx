import type { DirectionFinding } from "@rail-op-sim/shared";
import { useTimetableStore } from "#/store/timetable-store";

const HINTS: Record<DirectionFinding["check"], string> = {
	startsFacingBuffers: "may start facing buffers",
	changeMayBeMissing: "change of direction may be missing",
	changeMayBeUnneeded: "change of direction may not be needed",
};

export function DirectionList({
	findings,
}: {
	findings: readonly DirectionFinding[];
}) {
	return (
		<ul>
			{findings.map((finding) => (
				<DirectionItem
					key={`${finding.check}\0${finding.ref}\0${finding.actionIndex}`}
					finding={finding}
				/>
			))}
		</ul>
	);
}

function DirectionItem({ finding }: { finding: DirectionFinding }) {
	const { check, ref, actionIndex, location } = finding;
	const selectService = useTimetableStore((s) => s.selectService);
	const selectAction = useTimetableStore((s) => s.selectAction);
	return (
		<li className="px-2 py-0.5">
			<button
				type="button"
				className="text-left underline"
				title={`Open this action in ${ref}`}
				onClick={() => {
					// why: choosing a service clears the chosen action.
					selectService(ref);
					selectAction(actionIndex);
				}}
			>
				{location === null ? ref : `${ref} at ${location}`}
			</button>
			<span className="ml-1.5 text-muted-foreground">{HINTS[check]}</span>
		</li>
	);
}
