import type { ServiceOrder } from "@rail-op-sim/shared";
import { Button } from "#/components/ui/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { placement } from "#/editor/placement";
import { useTimetableStore } from "#/store/timetable-store";

const ORDERS: readonly { value: ServiceOrder; label: string }[] = [
	{ value: "timetable", label: "Timetable order" },
	{ value: "reference", label: "By reference" },
	{ value: "time", label: "By time" },
];

export function ServiceOrderChoice() {
	const order = useTimetableStore((s) => s.serviceOrder);
	const store = useTimetableStore.getState;
	const map = placement.current?.map ?? null;

	return (
		<div className="flex flex-col gap-1 border-b border-border p-1">
			<Select
				value={order}
				onValueChange={(value) => {
					const chosen = ORDERS.find((o) => o.value === value);
					if (chosen) store().setServiceOrder(chosen.value);
				}}
			>
				<SelectTrigger
					size="sm"
					className="w-full"
					aria-label="Order of services"
				>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					{ORDERS.map(({ value, label }) => (
						<SelectItem key={value} value={value}>
							{label}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			{order === "timetable" ? null : (
				<Button
					variant="outline"
					size="xs"
					title="Make this the timetable order"
					onClick={() => store().keepServiceOrder(map)}
				>
					Keep this order
				</Button>
			)}
		</div>
	);
}
