import type { PresentTrain } from "@rail-op-sim/shared";
import type { ReactNode } from "react";
import { useTimetableStore } from "#/store/timetable-store";

export function platformWords(platforms: number | null): string {
	if (platforms === null) return "";
	return `, ${platforms} platform${platforms === 1 ? "" : "s"}`;
}

export function TrainButton({
	train,
}: {
	train: Pick<PresentTrain, "ref" | "run"> & Partial<PresentTrain>;
}) {
	const selectService = useTimetableStore((s) => s.selectService);
	return (
		<button
			type="button"
			className="text-left underline"
			title={`Open ${train.ref}`}
			onClick={() => selectService(train.ref)}
		>
			{train.ref}
			{train.run > 0 ? ` (repeat ${train.run})` : null}
			{train.remainsHere ? " remains here" : null}
		</button>
	);
}

export function Section({
	title,
	note,
	empty,
	controls,
	children,
}: {
	title: string;
	note: string;
	empty: boolean;
	controls?: ReactNode;
	children: ReactNode;
}) {
	return (
		<section aria-label={title}>
			<h3 className="px-2 pt-1 font-medium">{title}</h3>
			{controls}
			<p className="px-2 text-muted-foreground">
				{empty ? "Nothing to report" : note}
			</p>
			{empty ? null : children}
		</section>
	);
}
