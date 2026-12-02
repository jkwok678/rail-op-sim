import { ArrowLeft, X } from "@phosphor-icons/react";
import {
	aspectToLabel,
	BridgeUnderpassType,
	BufferType,
	CrossoverType,
	CurvedType,
	DirectedType,
	ExitType,
	FlyoverType,
	kindToShortLabel,
	LinkedType,
	ParapetType,
	recordOf,
	SignalAspect,
	type SignalAspectValue,
	SignalType,
	StraightType,
	SwitchType,
	subtypeWithAspect,
	type TrackKind,
} from "@rail-op-sim/shared";
import { Button } from "#/components/ui/button";
import { Separator } from "#/components/ui/separator";
import { ASPECT_SVG_MAP } from "#/lib/svgMap";
import { type ElementKind, useEditorStore } from "#/store/editor-store";
import { AspectPreview } from "./AspectPreview";
import { TrackPreview } from "./TrackPreview";

/** why: the palette is laid out this far right of the toolbar, and its crash card must use the same offset so the two never overlap. */
export const PALETTE_OFFSET_FROM_TOOLBAR_PX = 56;

/** why: display order is a palette concern, while the wording is shared with tooltips and undo labels. */
const CATEGORY_KINDS: TrackKind[] = [
	"straight",
	"curved",
	"switch",
	"signal",
	"buffer",
	"exit",
	"directed",
	"crossover",
	"flyover",
	"linked",
	"bridgeUnderpass",
];

const CATEGORY_LABELS: Record<TrackKind, string> = recordOf(
	CATEGORY_KINDS,
	kindToShortLabel,
);

const CATEGORIES: { kind: TrackKind; label: string }[] = CATEGORY_KINDS.map(
	(kind) => ({ kind, label: CATEGORY_LABELS[kind] }),
);

const ELEMENT_TYPES: {
	kind: ElementKind;
	label: string;
	hasSubtypes: boolean;
}[] = [
	{ kind: "namedLocation", label: "Named Location", hasSubtypes: false },
	{ kind: "concourse", label: "Concourse", hasSubtypes: false },
	{ kind: "parapet", label: "Parapet", hasSubtypes: true },
	{ kind: "platform", label: "Platform", hasSubtypes: true },
	{ kind: "levelCrossing", label: "Level Crossing", hasSubtypes: false },
];

const ELEMENT_LABELS: Record<ElementKind, string> = recordOf(
	ELEMENT_TYPES.map((entry) => entry.kind),
	(kind) => {
		let label = "";
		for (const entry of ELEMENT_TYPES) {
			if (entry.kind === kind) label = entry.label;
		}
		return label;
	},
);

const ALL_LABELS: Record<string, string> = {
	...CATEGORY_LABELS,
	...ELEMENT_LABELS,
};

const TRACK_SUBTYPE_VALUES: Record<string, string[]> = {
	straight: Object.values(StraightType),
	directed: Object.values(DirectedType),
	curved: Object.values(CurvedType),
	linked: Object.values(LinkedType),
	exit: Object.values(ExitType),
	buffer: Object.values(BufferType),
	signal: Object.values(SignalType),
	bridgeUnderpass: Object.values(BridgeUnderpassType),
	switch: Object.values(SwitchType),
	crossover: Object.values(CrossoverType),
	flyover: Object.values(FlyoverType),
};

const MULTI_VARIANT_ELEMENT_SUBTYPES: Record<string, string[]> = {
	parapet: Object.values(ParapetType),
	platform: [
		"PLATFORM_LEFT_SET",
		"PLATFORM_RIGHT_SET",
		"PLATFORM_UP_SET",
		"PLATFORM_DOWN_SET",
	],
};

const SINGLE_VARIANT_ELEMENT_SUBTYPES: Record<string, string[]> = {
	namedLocation: ["NAMEDLOCATION_SET"],
	concourse: ["CONCOURSE_SET"],
	levelCrossing: ["LEVELCROSSING"],
};

const SUBTYPE_VALUES: Record<string, string[]> = {
	...TRACK_SUBTYPE_VALUES,
	...MULTI_VARIANT_ELEMENT_SUBTYPES,
	...SINGLE_VARIANT_ELEMENT_SUBTYPES,
};

const DIRECT_PLACEMENT_SUBTYPE = {
	namedLocation: "NAMEDLOCATION_SET",
	concourse: "CONCOURSE_SET",
	levelCrossing: "LEVELCROSSING",
} as const;

type DirectPlacementKind = keyof typeof DIRECT_PLACEMENT_SUBTYPE;

function isDirectPlacementKind(kind: ElementKind): kind is DirectPlacementKind {
	return (
		kind === "namedLocation" || kind === "concourse" || kind === "levelCrossing"
	);
}

const ASPECT_OPTIONS: {
	value: SignalAspectValue;
	label: string;
	filename: string;
}[] = [
	{
		value: SignalAspect.FOUR_ASPECT,
		label: aspectToLabel(SignalAspect.FOUR_ASPECT),
		filename: ASPECT_SVG_MAP[SignalAspect.FOUR_ASPECT],
	},
	{
		value: SignalAspect.THREE_ASPECT,
		label: aspectToLabel(SignalAspect.THREE_ASPECT),
		filename: ASPECT_SVG_MAP[SignalAspect.THREE_ASPECT],
	},
	{
		value: SignalAspect.TWO_ASPECT,
		label: aspectToLabel(SignalAspect.TWO_ASPECT),
		filename: ASPECT_SVG_MAP[SignalAspect.TWO_ASPECT],
	},
	{
		value: SignalAspect.SHUNT,
		label: aspectToLabel(SignalAspect.SHUNT),
		filename: ASPECT_SVG_MAP[SignalAspect.SHUNT],
	},
];

export function AddPalette() {
	const tool = useEditorStore((s) => s.tool);
	const selectedKind = useEditorStore((s) => s.selectedKind);
	const selectedSubtype = useEditorStore((s) => s.selectedSubtype);
	const selectedAspect = useEditorStore((s) => s.selectedAspect);
	const selectKind = useEditorStore((s) => s.selectKind);
	const selectSubtype = useEditorStore((s) => s.selectSubtype);
	const setAspect = useEditorStore((s) => s.setAspect);
	const setTool = useEditorStore((s) => s.setTool);
	const toolbarPos = useEditorStore((s) => s.toolbarPos);

	if (tool !== "add") return null;

	// why: only a signal's art changes with aspect, and a shunt must show the shunt drawing.
	const previewAspect = selectedKind === "signal" ? selectedAspect : undefined;

	const handleElementClick = (kind: ElementKind, hasSubtypes: boolean) => {
		selectKind(kind);
		if (hasSubtypes || !isDirectPlacementKind(kind)) return;
		selectSubtype(DIRECT_PLACEMENT_SUBTYPE[kind]);
	};

	const subtypeValues = selectedKind
		? (SUBTYPE_VALUES[selectedKind] ?? [])
		: [];
	const hasSubtypeGrid = subtypeValues.length > 0;
	const isSingleSubtype = subtypeValues.length === 1;

	const headerTitle = selectedKind
		? (ALL_LABELS[selectedKind] ?? selectedKind)
		: "Add";

	return (
		<div
			className="absolute z-10 max-h-[75vh] min-w-[220px] overflow-y-auto rounded-xl border bg-background/95 p-3 shadow-sm backdrop-blur-sm"
			style={{
				left: toolbarPos.x + PALETTE_OFFSET_FROM_TOOLBAR_PX,
				top: toolbarPos.y,
			}}
		>
			<div className="mb-2 flex items-center justify-between gap-2">
				{selectedKind ? (
					<Button
						variant="ghost"
						size="icon-sm"
						aria-label="Back to categories"
						onClick={() => selectKind(null)}
					>
						<ArrowLeft size={16} />
					</Button>
				) : (
					<div className="size-7" />
				)}
				<span className="text-sm font-medium">{headerTitle}</span>
				<Button
					variant="ghost"
					size="icon-sm"
					aria-label="Close palette"
					onClick={() => setTool("select")}
				>
					<X size={16} />
				</Button>
			</div>

			{hasSubtypeGrid ? (
				<>
					{isSingleSubtype ? (
						<div className="py-2 text-center text-xs text-muted-foreground">
							Click on canvas to place.
						</div>
					) : (
						<div className="grid grid-cols-3 gap-1">
							{subtypeValues.map((subtype) => (
								<Button
									key={subtype}
									variant={selectedSubtype === subtype ? "secondary" : "ghost"}
									size="icon-lg"
									// why: the accessible name matches the tile's hover title, so the two cannot disagree about the aspect.
									aria-label={subtypeWithAspect(subtype, previewAspect)}
									aria-pressed={selectedSubtype === subtype}
									onClick={() => selectSubtype(subtype)}
								>
									<TrackPreview subtype={subtype} aspect={previewAspect} />
								</Button>
							))}
						</div>
					)}

					{selectedKind === "signal" && (
						<>
							<Separator className="my-2" />
							<div className="mb-1.5 text-xs font-medium text-muted-foreground">
								Signal type
							</div>
							<div className="flex flex-wrap gap-1">
								{ASPECT_OPTIONS.map(({ value, label, filename }) => (
									<Button
										key={value}
										variant={selectedAspect === value ? "secondary" : "ghost"}
										size="icon-lg"
										aria-label={label}
										aria-pressed={selectedAspect === value}
										onClick={() => setAspect(value)}
									>
										<AspectPreview filename={filename} />
									</Button>
								))}
							</div>
						</>
					)}
				</>
			) : (
				<>
					<div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
						Tracks
					</div>
					<div className="grid grid-cols-2 gap-1">
						{CATEGORIES.map(({ kind, label }) => (
							<Button
								key={kind}
								variant="ghost"
								size="sm"
								className="justify-start"
								onClick={() => selectKind(kind)}
							>
								{label}
							</Button>
						))}
					</div>

					<Separator className="my-2" />

					<div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
						Elements
					</div>
					<div className="grid grid-cols-2 gap-1">
						{ELEMENT_TYPES.map(({ kind, label, hasSubtypes }) => (
							<Button
								key={kind}
								variant="ghost"
								size="sm"
								className="justify-start"
								onClick={() => handleElementClick(kind, hasSubtypes)}
							>
								{label}
							</Button>
						))}
					</div>
				</>
			)}
		</div>
	);
}
