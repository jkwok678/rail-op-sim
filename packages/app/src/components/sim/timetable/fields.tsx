import { Crosshair } from "@phosphor-icons/react";
import { formatSimTime, tryParseSimTime } from "@rail-op-sim/shared";
import { useId, useState } from "react";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "#/components/ui/select";
import { useChanged } from "#/hooks/useChanged";

function Label({ htmlFor, children }: { htmlFor: string; children: string }) {
	return (
		<label
			htmlFor={htmlFor}
			className="block text-[10px] text-muted-foreground"
		>
			{children}
		</label>
	);
}

/** why: a half-typed time is neither committed nor snapped back, so "6" on the way to "06:30" stays on screen and flagged. */
export function TimeField({
	label,
	value,
	onCommit,
	disabled,
}: {
	label: string;
	value: number | undefined;
	onCommit: (time: number) => void;
	disabled?: boolean;
}) {
	const id = useId();
	const asText = value === undefined ? "" : formatSimTime(value);
	const [text, setText] = useState(asText);
	// why: the text follows the model when a load, an undo, or another action reuses this field.
	if (useChanged(asText)) setText(asText);

	const parsed = tryParseSimTime(text);
	const invalid = text.trim() !== "" && parsed === null;

	return (
		<div className="flex flex-col gap-0.5">
			<Label htmlFor={id}>{label}</Label>
			<Input
				id={id}
				value={text}
				disabled={disabled}
				aria-invalid={invalid}
				placeholder="HH:MM"
				className="tabular-nums"
				onChange={(e) => {
					setText(e.target.value);
					const next = tryParseSimTime(e.target.value);
					if (next !== null) onCommit(next);
				}}
			/>
		</div>
	);
}

export function CheckField({
	label,
	checked,
	onCommit,
}: {
	label: string;
	checked: boolean;
	onCommit: (checked: boolean) => void;
}) {
	const id = useId();
	return (
		<div className="flex items-center gap-1.5">
			<input
				id={id}
				type="checkbox"
				checked={checked}
				onChange={(e) => onCommit(e.target.checked)}
			/>
			<label htmlFor={id} className="text-[10px] text-muted-foreground">
				{label}
			</label>
		</div>
	);
}

export function TextField({
	label,
	value,
	onCommit,
	placeholder,
	maxLength,
}: {
	label: string;
	value: string;
	onCommit: (value: string) => void;
	placeholder?: string;
	maxLength?: number;
}) {
	const id = useId();
	return (
		<div className="flex flex-col gap-0.5">
			<Label htmlFor={id}>{label}</Label>
			<Input
				id={id}
				value={value}
				placeholder={placeholder}
				maxLength={maxLength}
				onChange={(e) => onCommit(e.target.value)}
			/>
		</div>
	);
}

/** why: every keystroke commits, so a headcode can pass through one another service has. That one stays on screen and flagged instead, and leaving it there puts back the headcode the edit began with. */
export function HeadcodeField({
	value,
	taken,
	maxLength,
	onCommit,
}: {
	value: string;
	taken: readonly string[];
	maxLength?: number;
	onCommit: (value: string) => void;
}) {
	const id = useId();
	const errorId = useId();
	const [text, setText] = useState(value);
	const [original, setOriginal] = useState(value);
	if (useChanged(value)) setText(value);
	const clash = text !== value && taken.includes(text);

	return (
		<div className="flex flex-col gap-0.5">
			<Label htmlFor={id}>Headcode</Label>
			<Input
				id={id}
				value={text}
				maxLength={maxLength}
				aria-invalid={clash}
				aria-describedby={clash ? errorId : undefined}
				onFocus={() => setOriginal(value)}
				onChange={(e) => {
					setText(e.target.value);
					if (!taken.includes(e.target.value)) onCommit(e.target.value);
				}}
				onBlur={() => {
					setText(value);
					if (clash) onCommit(original);
				}}
			/>
			{clash ? (
				<p id={errorId} role="alert" className="text-[10px] text-destructive">
					Another service has this headcode.
				</p>
			) : null}
		</div>
	);
}

/** why: a cleared box is not committed, so it does not become a zero the user did not type. */
export function NumberField({
	label,
	value,
	onCommit,
	min,
	step,
}: {
	label: string;
	value: number;
	onCommit: (value: number) => void;
	min?: number;
	step?: number;
}) {
	const id = useId();
	const [text, setText] = useState(String(value));
	if (useChanged(value)) setText(String(value));

	return (
		<div className="flex flex-col gap-0.5">
			<Label htmlFor={id}>{label}</Label>
			<Input
				id={id}
				type="number"
				min={min}
				step={step}
				value={text}
				className="tabular-nums"
				onChange={(e) => {
					setText(e.target.value);
					const next = Number(e.target.value);
					if (e.target.value.trim() !== "" && Number.isFinite(next)) {
						onCommit(next);
					}
				}}
			/>
		</div>
	);
}

/** why: a value the list no longer offers stays as an option, so renaming a platform does not silently retarget the service. */
export function ChoiceField({
	label,
	value,
	options,
	onCommit,
	emptyHint,
}: {
	label: string;
	value: string;
	options: string[];
	onCommit: (value: string) => void;
	emptyHint: string;
}) {
	const id = useId();
	const missing = value !== "" && !options.includes(value);
	const shown = missing ? [value, ...options] : options;

	if (options.length === 0 && !missing) {
		return (
			<div className="flex flex-col gap-0.5">
				<Label htmlFor={id}>{label}</Label>
				<p id={id} className="py-1.5 text-[10px] text-muted-foreground italic">
					{emptyHint}
				</p>
			</div>
		);
	}

	return (
		<div className="flex flex-col gap-0.5">
			<Label htmlFor={id}>{label}</Label>
			<Select value={value} onValueChange={onCommit}>
				<SelectTrigger
					id={id}
					size="sm"
					className="w-full"
					aria-invalid={missing}
				>
					<SelectValue placeholder="Choose…" />
				</SelectTrigger>
				<SelectContent>
					{shown.map((option) => (
						<SelectItem key={option} value={option}>
							{option}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
		</div>
	);
}

/** why: a cell read from a saved file stays editable by hand, so it does not have to be picked on the map. */
export function CellField({
	label,
	value,
	onCommit,
	onPick,
	picking,
}: {
	label: string;
	value: { gx: number; gy: number };
	onCommit: (cell: { gx: number; gy: number }) => void;
	onPick: () => void;
	picking: boolean;
}) {
	const id = useId();
	return (
		<div className="flex flex-col gap-0.5">
			<Label htmlFor={`${id}-x`}>{label}</Label>
			<div className="flex items-center gap-1">
				<Input
					id={`${id}-x`}
					type="number"
					aria-label={`${label} x`}
					value={value.gx}
					className="tabular-nums"
					onChange={(e) => onCommit({ ...value, gx: Number(e.target.value) })}
				/>
				<Input
					type="number"
					aria-label={`${label} y`}
					value={value.gy}
					className="tabular-nums"
					onChange={(e) => onCommit({ ...value, gy: Number(e.target.value) })}
				/>
				<Button
					variant={picking ? "default" : "outline"}
					size="icon-sm"
					onClick={onPick}
					aria-pressed={picking}
					aria-label={
						picking
							? `Click the map to set ${label}`
							: `Pick ${label} on the map`
					}
					title={picking ? "Click the map, or press Escape" : "Pick on the map"}
				>
					<Crosshair />
				</Button>
			</div>
		</div>
	);
}
