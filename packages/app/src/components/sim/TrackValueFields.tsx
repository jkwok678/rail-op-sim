import { Input } from "#/components/ui/input";

export interface TrackValues {
	mainSpeed: string;
	mainLength: string;
	secondarySpeed: string;
	secondaryLength: string;
}

function parsePositiveNumber(raw: string): number | null {
	const n = Number(raw);
	return !Number.isNaN(n) && n > 0 ? n : null;
}

export function parsePositivePair(
	a: string,
	b: string,
): [number, number] | null {
	const first = parsePositiveNumber(a);
	const second = parsePositiveNumber(b);
	return first !== null && second !== null ? [first, second] : null;
}

function NumberField({
	id,
	label,
	value,
	onChange,
}: {
	id: string;
	label: string;
	value: string;
	onChange: (value: string) => void;
}) {
	return (
		<>
			<label htmlFor={id} className="block mb-1 text-muted-foreground">
				{label}
			</label>
			<Input
				id={id}
				type="number"
				min={1}
				value={value}
				onChange={(e) => onChange(e.target.value)}
				className="mb-2"
			/>
		</>
	);
}

export function TrackValueFields({
	values,
	hasSecondary,
	onChange,
}: {
	values: TrackValues;
	hasSecondary: boolean;
	onChange: (patch: Partial<TrackValues>) => void;
}) {
	return (
		<>
			<NumberField
				id="section-main-speed"
				label="Main Speed (km/h)"
				value={values.mainSpeed}
				onChange={(mainSpeed) => onChange({ mainSpeed })}
			/>
			<NumberField
				id="section-main-length"
				label="Main Length — total (m)"
				value={values.mainLength}
				onChange={(mainLength) => onChange({ mainLength })}
			/>
			{hasSecondary && (
				<>
					<div className="border-t border-border my-2" />
					<div className="text-muted-foreground mb-1 font-medium">
						Secondary Path
					</div>
					<NumberField
						id="section-secondary-speed"
						label="Secondary Speed (km/h)"
						value={values.secondarySpeed}
						onChange={(secondarySpeed) => onChange({ secondarySpeed })}
					/>
					<NumberField
						id="section-secondary-length"
						label="Secondary Length (m)"
						value={values.secondaryLength}
						onChange={(secondaryLength) => onChange({ secondaryLength })}
					/>
				</>
			)}
		</>
	);
}
