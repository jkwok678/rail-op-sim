import { Input } from "#/components/ui/input";

export interface TrackValues {
	mainSpeed: string;
	mainLength: string;
	secondarySpeed: string;
	secondaryLength: string;
}

function parsePositiveNumber(raw: string): number | null {
	const n = Number(raw);
	return Number.isFinite(n) && n > 0 ? n : null;
}

/** why: null for a blank, which means no change, and undefined for a bad number. */
export function parsePositiveOrBlank(raw: string): number | null | undefined {
	if (raw.trim() === "") return null;
	return parsePositiveNumber(raw) ?? undefined;
}

export function parsePositivePair(
	a: string,
	b: string,
): [number, number] | null {
	const first = parsePositiveNumber(a);
	const second = parsePositiveNumber(b);
	return first !== null && second !== null ? [first, second] : null;
}

export function NumberField({
	id,
	label,
	value,
	showInvalid,
	blankMeans,
	onChange,
}: {
	id: string;
	label: string;
	value: string;
	showInvalid: boolean;
	/** why: only a field given this may be left blank. */
	blankMeans?: string;
	onChange: (value: string) => void;
}) {
	const invalid =
		blankMeans === undefined
			? parsePositiveNumber(value) === null
			: parsePositiveOrBlank(value) === undefined;
	return (
		<>
			<label htmlFor={id} className="block mb-1 text-muted-foreground">
				{label}
			</label>
			<Input
				id={id}
				// why: a number input reports a half-typed number as blank, which would pass for one left blank on purpose.
				type={blankMeans === undefined ? "number" : "text"}
				inputMode="decimal"
				placeholder={blankMeans}
				min={1}
				value={value}
				aria-invalid={showInvalid && invalid}
				onChange={(e) => onChange(e.target.value)}
				className="mb-2"
			/>
		</>
	);
}

export function TrackValueFields({
	idPrefix,
	mainLengthLabel,
	values,
	hasSecondary,
	showInvalid = false,
	onChange,
}: {
	idPrefix: string;
	mainLengthLabel: string;
	values: TrackValues;
	hasSecondary: boolean;
	showInvalid?: boolean;
	onChange: (patch: Partial<TrackValues>) => void;
}) {
	return (
		<>
			<NumberField
				id={`${idPrefix}-main-speed`}
				showInvalid={showInvalid}
				label="Main Speed (km/h)"
				value={values.mainSpeed}
				onChange={(mainSpeed) => onChange({ mainSpeed })}
			/>
			<NumberField
				id={`${idPrefix}-main-length`}
				showInvalid={showInvalid}
				label={mainLengthLabel}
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
						id={`${idPrefix}-secondary-speed`}
						showInvalid={showInvalid}
						label="Secondary Speed (km/h)"
						value={values.secondarySpeed}
						onChange={(secondarySpeed) => onChange({ secondarySpeed })}
					/>
					<NumberField
						id={`${idPrefix}-secondary-length`}
						showInvalid={showInvalid}
						label="Secondary Length (m)"
						value={values.secondaryLength}
						onChange={(secondaryLength) => onChange({ secondaryLength })}
					/>
				</>
			)}
		</>
	);
}
