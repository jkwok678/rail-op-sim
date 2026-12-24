import {
	formatSimTime,
	hasErrors,
	issuesForService,
	reverseService,
	type Service,
} from "@rail-op-sim/shared";
import { useId, useState } from "react";
import { ExpandRepeats } from "#/components/sim/timetable/ExpandRepeats";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { placement } from "#/editor/placement";
import { useChanged } from "#/hooks/useChanged";
import { useTimetableStore } from "#/store/timetable-store";

function reverseHint(service: Service, hasProblems: boolean): string {
	if (service.actions.length < 2) {
		return "Only a service with two or more actions can be reversed";
	}
	if (hasProblems) return "Fix this service's problems before reversing it";
	return "Add this service in reverse below. Its times start at 00:00, so use Later to move them, then choose its start and finish";
}

function ReverseButton({ service }: { service: Service }) {
	const insertService = useTimetableStore((s) => s.insertService);
	const hasProblems = useTimetableStore((s) =>
		hasErrors(issuesForService(s.issues, service.ref)),
	);
	const map = placement.current?.map ?? null;
	const hint = reverseHint(service, hasProblems);

	return (
		// why: a disabled button ignores the pointer, so its own title would never show.
		<span title={hint}>
			<Button
				variant="outline"
				size="xs"
				title={hint}
				disabled={hasProblems || service.actions.length < 2}
				onClick={() => insertService(reverseService(service), map)}
			>
				Reverse
			</Button>
		</span>
	);
}

export function ServiceTools({ service }: { service: Service }) {
	const shiftService = useTimetableStore((s) => s.shiftService);
	const map = placement.current?.map ?? null;
	const problemId = useId();
	const [minutesText, setMinutesText] = useState("1");
	const [problem, setProblem] = useState<string | null>(null);
	// why: the problem names a time, which is out of date once the service is edited or another is chosen.
	if (useChanged(service)) setProblem(null);

	const minutes = Number(minutesText);
	const valid = Number.isInteger(minutes) && minutes > 0;

	const shift = (seconds: number): void => {
		const refused = shiftService(service.ref, seconds, map);
		setProblem(
			refused === null
				? null
				: `Nothing moved: ${formatSimTime(refused)} would fall outside 00:00 to 95:59.`,
		);
	};

	return (
		<div className="mt-2 border border-border px-2 py-1">
			<div className="flex items-center gap-1.5">
				<span className="flex-1 text-[10px] text-muted-foreground">
					Shift times (min)
				</span>
				<Input
					type="number"
					min={1}
					step={1}
					value={minutesText}
					aria-label="Minutes to shift by"
					aria-invalid={!valid}
					aria-describedby={problem ? problemId : undefined}
					className="w-16 tabular-nums"
					onChange={(e) => setMinutesText(e.target.value)}
				/>
				<Button
					variant="outline"
					size="xs"
					title="Move every time in this service earlier"
					disabled={!valid}
					onClick={() => shift(-minutes * 60)}
				>
					Earlier
				</Button>
				<Button
					variant="outline"
					size="xs"
					title="Move every time in this service later"
					disabled={!valid}
					onClick={() => shift(minutes * 60)}
				>
					Later
				</Button>
			</div>
			{problem ? (
				<p
					id={problemId}
					role="alert"
					className="mt-1 text-[10px] text-destructive"
				>
					{problem}
				</p>
			) : null}
			<div className="mt-1 flex flex-wrap items-center gap-1.5">
				<span className="flex-1 text-[10px] text-muted-foreground">
					New services from this one
				</span>
				<ReverseButton service={service} />
				<ExpandRepeats service={service} />
			</div>
		</div>
	);
}
