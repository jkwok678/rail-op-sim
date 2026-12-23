import { isSameImage, type PictureImage } from "@rail-op-sim/shared";
import { useShallow } from "zustand/react/shallow";
import { Button } from "#/components/ui/button";
import { withKeys } from "#/lib/listKeys";
import { choosePictureFile, picturesToOffer } from "#/lib/pictureActions";
import { PIXEL_STEPS, type PixelStep } from "#/lib/pixelStep";
import { type LabelKind, useEditorStore } from "#/store/editor-store";
import { PALETTE_OFFSET_FROM_TOOLBAR_PX } from "./AddPalette";

function Choices<T>({
	legend,
	choices,
	value,
	onChange,
}: {
	legend: string;
	choices: readonly { value: T; label: string }[];
	value: T;
	onChange: (value: T) => void;
}) {
	return (
		<fieldset>
			<legend className="mb-1 font-medium text-muted-foreground">
				{legend}
			</legend>
			<div className="flex gap-1">
				{choices.map((choice) => (
					<Button
						key={choice.label}
						size="xs"
						variant={choice.value === value ? "secondary" : "ghost"}
						aria-pressed={choice.value === value}
						onClick={() => onChange(choice.value)}
					>
						{choice.label}
					</Button>
				))}
			</div>
		</fieldset>
	);
}

const LABEL_KINDS: { value: LabelKind; label: string }[] = [
	{ value: "text", label: "Text" },
	{ value: "picture", label: "Picture" },
];

const STEPS: { value: PixelStep | null; label: string }[] = [
	{ value: null, label: "Free" },
	...PIXEL_STEPS.map((value) => ({ value, label: String(value) })),
];

function PictureButton({
	image,
	chosen,
}: {
	image: PictureImage;
	chosen: boolean;
}) {
	const setPictureToPlace = useEditorStore((s) => s.setPictureToPlace);
	return (
		<Button
			variant={chosen ? "secondary" : "ghost"}
			className="h-10 w-full justify-start"
			title={image.name}
			aria-pressed={chosen}
			onClick={() => setPictureToPlace(image)}
		>
			<img
				src={`data:${image.type};base64,${image.data}`}
				alt=""
				className="size-8 shrink-0 border border-border object-contain"
			/>
			<span className="truncate">{image.name}</span>
		</Button>
	);
}

function PictureList() {
	const chosen = useEditorStore((s) => s.pictureToPlace);
	// why: React cannot see the map change, but every change to it reaches the store, which runs this selector again.
	const images = useEditorStore(
		useShallow((s) => picturesToOffer(s.pictureToPlace)),
	);
	return (
		<div className="space-y-2">
			{images.length > 0 && (
				<ul className="max-h-[40vh] overflow-y-auto">
					{withKeys(images, ({ name }) => name).map(({ key, item }) => (
						<li key={key}>
							<PictureButton
								image={item}
								chosen={chosen !== null && isSameImage(item, chosen)}
							/>
						</li>
					))}
				</ul>
			)}
			<Button
				variant="outline"
				size="xs"
				onClick={() => void choosePictureFile()}
			>
				Choose a file…
			</Button>
			<p className="text-muted-foreground">
				{chosen
					? "Click the map to place its top left corner. Press Escape to stop."
					: "Choose a picture to place on the map."}
			</p>
		</div>
	);
}

export function TextToolPanel() {
	const tool = useEditorStore((s) => s.tool);
	const labelKind = useEditorStore((s) => s.labelKind);
	const setLabelKind = useEditorStore((s) => s.setLabelKind);
	const pixelStep = useEditorStore((s) => s.pixelStep);
	const setPixelStep = useEditorStore((s) => s.setPixelStep);
	const toolbarPos = useEditorStore((s) => s.toolbarPos);

	if (tool !== "text") return null;

	return (
		<section
			aria-label="Text and pictures"
			className="absolute z-10 w-56 space-y-3 rounded-xl border bg-background/95 p-3 text-xs shadow-sm backdrop-blur-sm"
			style={{
				left: toolbarPos.x + PALETTE_OFFSET_FROM_TOOLBAR_PX,
				top: toolbarPos.y,
			}}
		>
			<Choices
				legend="Add"
				choices={LABEL_KINDS}
				value={labelKind}
				onChange={setLabelKind}
			/>
			{labelKind === "picture" && <PictureList />}
			<Choices
				legend="Step in pixels, 16 to a cell"
				choices={STEPS}
				value={pixelStep}
				onChange={setPixelStep}
			/>
		</section>
	);
}
