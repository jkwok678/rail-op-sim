import type { ActionDueView } from "@rail-op-sim/shared";
import { Button } from "#/components/ui/button";
import { toggleActionsDue } from "#/lib/operateActions";
import { showCell, showTrain } from "#/lib/showOnMap";
import { useOperateStore } from "#/store/operate-store";

/** why: one shared empty list keeps the selector stable before the first view. */
const NONE_DUE: ActionDueView[] = [];

function dueLabel(due: ActionDueView["due"]): string {
	if (due === "now") return "Now";
	return due === 0 ? "<1 min" : `${due} min`;
}

function showAction({ where }: ActionDueView): void {
	if (!("trainId" in where)) {
		showCell(where);
		return;
	}
	const trains = useOperateStore.getState().view?.trains;
	const train = trains?.find((t) => t.id === where.trainId);
	if (train) showTrain(train);
}

const rowKey = ({ where }: ActionDueView): string =>
	"trainId" in where ? `${where.trainId}` : `${where.gx},${where.gy}`;

/** why: RailOS §11, the trains that will need the signaller next, so the list is worth watching when they are off the screen. */
export function ActionsDue() {
	const shown = useOperateStore((s) => s.showActionsDue);
	return (
		<>
			<div className="flex items-center justify-between border-t border-border px-3 py-1">
				<span className="font-medium">Actions due</span>
				<Button
					variant="ghost"
					size="xs"
					aria-expanded={shown}
					aria-label={shown ? "Hide actions due" : "Show actions due"}
					onClick={toggleActionsDue}
				>
					{shown ? "Hide" : "Show"}
				</Button>
			</div>
			{shown ? <ActionList /> : null}
		</>
	);
}

function ActionList() {
	const actions = useOperateStore((s) => s.view?.actionsDue ?? NONE_DUE);
	return (
		<section
			aria-label="Actions due"
			className="max-h-36 shrink-0 overflow-y-auto border-t border-border py-1"
		>
			{actions.length === 0 ? (
				<p className="px-3 text-muted-foreground">Nothing due.</p>
			) : (
				<ul>
					{actions.map((action) => (
						<li key={rowKey(action)}>
							<button
								type="button"
								title="Show on the map"
								className="flex w-full justify-between px-3 py-0.5 text-left outline-none hover:bg-muted/50 focus-visible:bg-muted"
								onClick={() => showAction(action)}
							>
								<span
									className="font-mono"
									title={action.delayed ? "Randomly delayed" : undefined}
								>
									{action.headcode}
									{action.delayed ? "+" : ""}
								</span>{" "}
								<span
									className={
										action.due === "now"
											? "text-amber-700 dark:text-amber-300"
											: "text-muted-foreground tabular-nums"
									}
								>
									{dueLabel(action.due)}
								</span>
							</button>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}
