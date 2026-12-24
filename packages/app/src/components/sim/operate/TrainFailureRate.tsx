import { useId, useState } from "react";
import { Input } from "#/components/ui/input";
import { setTrainFailureHours } from "#/lib/operateActions";
import { useOperateStore } from "#/store/operate-store";

const MAX_DIGITS = 4;

/** why: RailOS lets this be set only before the start, and then shows it only if it is on. */
export function TrainFailureRate() {
	const hours = useOperateStore((s) => s.view?.disruptions.trainFailureHours);
	const run = useOperateStore((s) => s.view?.run);
	if (hours === undefined) return null;
	if (run === "prestart") return <HoursBox saved={hours} />;
	if (hours === 0) return null;
	return (
		<p className="flex justify-between">
			<span className="text-muted-foreground">
				Hours between failures of a train
			</span>
			<span className="tabular-nums">{hours}</span>
		</p>
	);
}

/** why: keeps its own text, so typing does not wait for the engine to answer. */
function HoursBox({ saved }: { saved: number }) {
	const id = useId();
	const [text, setText] = useState(saved > 0 ? String(saved) : "");
	const change = (typed: string) => {
		const digits = typed.replace(/\D/g, "").slice(0, MAX_DIGITS);
		setText(digits);
		setTrainFailureHours(Number(digits));
	};
	return (
		<div className="flex items-center justify-between gap-2">
			<label htmlFor={id} className="text-muted-foreground">
				Hours between failures of a train
			</label>
			<Input
				id={id}
				inputMode="numeric"
				placeholder="Never"
				className="h-6 w-16 text-right tabular-nums"
				value={text}
				onChange={(e) => change(e.target.value)}
			/>
		</div>
	);
}
