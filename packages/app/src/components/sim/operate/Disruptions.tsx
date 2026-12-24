import { useState } from "react";
import { DelaySetting } from "#/components/sim/operate/DelaySetting";
import { FailureSetting } from "#/components/sim/operate/FailureSetting";
import { TrainFailureRate } from "#/components/sim/operate/TrainFailureRate";
import { Button } from "#/components/ui/button";

/** why: closed by default, as most sessions run with everything off. */
export function Disruptions() {
	const [shown, setShown] = useState(false);
	return (
		<>
			<div className="flex items-center justify-between border-t border-border px-3 py-1">
				<span className="font-medium">Disruptions</span>
				<Button
					variant="ghost"
					size="xs"
					aria-expanded={shown}
					aria-label={shown ? "Hide disruptions" : "Show disruptions"}
					onClick={() => setShown(!shown)}
				>
					{shown ? "Hide" : "Show"}
				</Button>
			</div>
			{shown ? (
				<section
					aria-label="Disruptions"
					className="flex flex-col gap-1.5 border-t border-border px-3 py-1.5"
				>
					<DelaySetting />
					<TrainFailureRate />
					<FailureSetting />
				</section>
			) : null}
		</>
	);
}
