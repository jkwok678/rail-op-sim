import {
	type Action,
	actionTime,
	isIntermediateAction,
	type SimTime,
} from "@rail-op-sim/shared";
import {
	ACTION_KIND_OPTIONS,
	actionKindLabel,
	createAction,
} from "./actionKinds";
import { ChoiceField } from "./fields";

/** why: adding another start or finish puts it last with a new time, so changing one in place is the only way to keep the time it has. */
export function ActionKindField({
	action,
	timeBefore,
	onChange,
}: {
	action: Action;
	timeBefore: SimTime | null;
	onChange: (action: Action) => void;
}) {
	if (isIntermediateAction(action)) return null;
	const group = ACTION_KIND_OPTIONS.find((o) => o.kind === action.kind)?.group;
	const options = ACTION_KIND_OPTIONS.filter((o) => o.group === group);

	const change = (label: string): void => {
		const kind = options.find((o) => o.label === label)?.kind;
		if (kind === undefined || kind === action.kind) return;
		const time = actionTime(action) ?? timeBefore ?? undefined;
		onChange(createAction(kind, { time }));
	};

	return (
		<ChoiceField
			label="Kind"
			value={actionKindLabel(action.kind)}
			options={options.map((o) => o.label)}
			onCommit={change}
			emptyHint=""
		/>
	);
}
