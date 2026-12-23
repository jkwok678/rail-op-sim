import type { SignalAspectValue } from "@rail-op-sim/shared";
import { type FormEvent, useState } from "react";
import { AspectPicker } from "#/components/sim/AspectPicker";
import {
	parsePositivePair,
	TrackValueFields,
	type TrackValues,
} from "#/components/sim/TrackValueFields";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { KbdGroup } from "#/components/ui/kbd";
import { placement } from "#/editor/placement";
import type { ElementEdit } from "#/editor/tools/SelectTool";
import { useChanged } from "#/hooks/useChanged";
import { shortcutKeys } from "#/lib/shortcuts";
import {
	type NameableKind,
	type SelectedElement,
	useEditorStore,
} from "#/store/editor-store";

const NAME_LABELS: Record<NameableKind, string> = {
	namedLocation: "Location Name",
	concourse: "Concourse Name",
	platform: "Platform Name",
	bridgeUnderpass: "Bridge / Underpass Name",
};

interface ElementDraft {
	name: string;
	values: TrackValues;
	/** why: null until one is picked, so an odd aspect from a hand-edited save is left alone. */
	aspect: SignalAspectValue | null;
	refused: boolean;
}

function draftFor({ name, track }: SelectedElement): ElementDraft {
	return {
		name: name?.text ?? "",
		values: {
			mainSpeed: String(track?.mainSpeed ?? ""),
			mainLength: String(track?.mainLength ?? ""),
			secondarySpeed: String(track?.secondarySpeed ?? ""),
			secondaryLength: String(track?.secondaryLength ?? ""),
		},
		aspect: null,
		refused: false,
	};
}

/** why: undefined when a number is bad, so nothing is applied rather than only the good half. */
function parseSpeedAndLength(
	{ track }: SelectedElement,
	values: TrackValues,
): ElementEdit["speedAndLength"] | undefined {
	if (!track) return null;
	const main = parsePositivePair(values.mainSpeed, values.mainLength);
	if (!main) return undefined;
	const [mainSpeed, mainLength] = main;
	if (track.secondarySpeed === null) return { mainSpeed, mainLength };
	const secondary = parsePositivePair(
		values.secondarySpeed,
		values.secondaryLength,
	);
	if (!secondary) return undefined;
	const [secondarySpeed, secondaryLength] = secondary;
	return { mainSpeed, mainLength, secondarySpeed, secondaryLength };
}

function ElementForm({ element }: { element: SelectedElement }) {
	const setSelectedElement = useEditorStore((s) => s.setSelectedElement);
	const [draft, setDraft] = useState(() => draftFor(element));
	// why: an undo or another click changes the element under an open panel, and the old numbers must not be applied to it.
	if (useChanged(element)) setDraft(draftFor(element));

	const { gx, gy, title, track, name } = element;

	const handleApply = (e: FormEvent) => {
		e.preventDefault();
		const speedAndLength = parseSpeedAndLength(element, draft.values);
		setDraft((prev) => ({ ...prev, refused: speedAndLength === undefined }));
		if (speedAndLength === undefined) return;
		placement.current?.applyElementEdit({
			speedAndLength,
			name: name ? draft.name : null,
			aspect: draft.aspect,
		});
	};

	return (
		<form
			aria-label="Selected element"
			// why: the browser's own checks would refuse a decimal speed and hide the message below.
			noValidate
			onSubmit={handleApply}
			className="absolute right-4 top-16 z-10 w-80 rounded-none border border-border bg-background/95 p-3 shadow-sm backdrop-blur-sm text-xs"
		>
			<div className="font-medium mb-2">{title}</div>
			<div className="text-muted-foreground mb-2 space-y-0.5">
				<div>
					Position ({gx}, {gy})
				</div>
				{track && <div>Direction: {track.directionLabel}</div>}
			</div>
			{name && (
				<>
					<label
						htmlFor="element-name"
						className="block mb-1 text-muted-foreground"
					>
						{NAME_LABELS[name.kind]}
					</label>
					<Input
						id="element-name"
						value={draft.name}
						onChange={(e) =>
							setDraft((prev) => ({ ...prev, name: e.target.value }))
						}
						className="mb-2"
					/>
				</>
			)}
			{track && (
				<TrackValueFields
					idPrefix="element"
					mainLengthLabel="Main Length (m)"
					values={draft.values}
					hasSecondary={track.secondarySpeed !== null}
					showInvalid={draft.refused}
					onChange={(patch) =>
						setDraft((prev) => ({
							...prev,
							values: { ...prev.values, ...patch },
						}))
					}
				/>
			)}
			{track && track.aspect !== null && (
				<AspectPicker
					value={draft.aspect ?? track.aspect}
					onChange={(aspect) => setDraft((prev) => ({ ...prev, aspect }))}
				/>
			)}
			{draft.refused && (
				<div role="alert" className="mb-2 text-destructive">
					Speed and length must be more than 0.
				</div>
			)}
			<div className="flex gap-1.5 mt-3">
				<Button
					type="button"
					variant="outline"
					size="xs"
					onClick={() => setSelectedElement(null)}
				>
					Close
					<KbdGroup className="ml-1" keys={shortcutKeys("escape")} />
				</Button>
				{(track || name) && (
					<Button type="submit" variant="default" size="xs">
						Apply
						<KbdGroup className="ml-1" keys={shortcutKeys("applySection")} />
					</Button>
				)}
			</div>
		</form>
	);
}

export function ElementPanel() {
	const element = useEditorStore((s) => s.selectedElement);
	return element ? <ElementForm element={element} /> : null;
}
