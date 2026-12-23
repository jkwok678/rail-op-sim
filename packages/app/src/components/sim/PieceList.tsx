import { ArrowLeft, X } from "@phosphor-icons/react";
import {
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
	type SignalAspectValue,
	SignalType,
	StraightType,
	SwitchType,
	subtypeWithAspect,
	type TrackKind,
} from "@rail-op-sim/shared";
import { Button } from "#/components/ui/button";
import { Separator } from "#/components/ui/separator";
import type { AddKind, ElementKind } from "#/store/editor-store";
import { AspectPicker } from "./AspectPicker";
import { TrackPreview } from "./TrackPreview";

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
}[] = [
	{ kind: "namedLocation", label: "Named Location" },
	{ kind: "concourse", label: "Concourse" },
	{ kind: "parapet", label: "Parapet" },
	{ kind: "platform", label: "Platform" },
	{ kind: "levelCrossing", label: "Level Crossing" },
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

export interface PieceListProps {
	/** why: what the header says until a kind is chosen. */
	title: string;
	kind: AddKind | null;
	selectedSubtype: string | null;
	aspect: SignalAspectValue;
	without?: ElementKind;
	onKindChange: (kind: AddKind | null) => void;
	/** why: a kind with a single piece is chosen from the first page, so its kind has not been reported yet. */
	onPieceChosen: (kind: AddKind, subtype: string) => void;
	onAspectChange: (aspect: SignalAspectValue) => void;
	onClose: () => void;
}

export function PieceList({
	title,
	kind,
	selectedSubtype,
	aspect,
	without,
	onKindChange,
	onPieceChosen,
	onAspectChange,
	onClose,
}: PieceListProps) {
	const subtypes = kind ? SUBTYPE_VALUES[kind] : undefined;

	return (
		<>
			<PieceListHeader
				title={kind ? (ALL_LABELS[kind] ?? kind) : title}
				onBack={kind ? () => onKindChange(null) : null}
				onClose={onClose}
			/>
			{kind && subtypes ? (
				<SubtypePage
					kind={kind}
					subtypes={subtypes}
					selectedSubtype={selectedSubtype}
					aspect={aspect}
					onPieceChosen={onPieceChosen}
					onAspectChange={onAspectChange}
				/>
			) : (
				<KindPage
					without={without}
					onKindChange={onKindChange}
					onPieceChosen={onPieceChosen}
				/>
			)}
		</>
	);
}

function PieceListHeader({
	title,
	onBack,
	onClose,
}: {
	title: string;
	onBack: (() => void) | null;
	onClose: () => void;
}) {
	return (
		<div className="mb-2 flex items-center justify-between gap-2">
			{onBack ? (
				<Button
					variant="ghost"
					size="icon-sm"
					aria-label="Back to categories"
					onClick={onBack}
				>
					<ArrowLeft size={16} />
				</Button>
			) : (
				<div className="size-7" />
			)}
			<span className="text-sm font-medium">{title}</span>
			<Button
				variant="ghost"
				size="icon-sm"
				aria-label="Close palette"
				onClick={onClose}
			>
				<X size={16} />
			</Button>
		</div>
	);
}

function SubtypePage({
	kind,
	subtypes,
	selectedSubtype,
	aspect,
	onPieceChosen,
	onAspectChange,
}: Pick<
	PieceListProps,
	"selectedSubtype" | "aspect" | "onPieceChosen" | "onAspectChange"
> & { kind: AddKind; subtypes: string[] }) {
	// why: only a signal's art changes with aspect, and a shunt must show the shunt drawing.
	const previewAspect = kind === "signal" ? aspect : undefined;
	return (
		<>
			{subtypes.length === 1 ? (
				<div className="py-2 text-center text-xs text-muted-foreground">
					Click on canvas to place.
				</div>
			) : (
				<div className="grid grid-cols-3 gap-1">
					{subtypes.map((subtype) => (
						<Button
							key={subtype}
							variant={selectedSubtype === subtype ? "secondary" : "ghost"}
							size="icon-lg"
							// why: the accessible name matches the tile's hover title, so the two cannot disagree about the aspect.
							aria-label={subtypeWithAspect(subtype, previewAspect)}
							aria-pressed={selectedSubtype === subtype}
							onClick={() => onPieceChosen(kind, subtype)}
						>
							<TrackPreview subtype={subtype} aspect={previewAspect} />
						</Button>
					))}
				</div>
			)}

			{kind === "signal" && (
				<>
					<Separator className="my-2" />
					<AspectPicker value={aspect} onChange={onAspectChange} />
				</>
			)}
		</>
	);
}

function KindPage({
	without,
	onKindChange,
	onPieceChosen,
}: Pick<PieceListProps, "onKindChange" | "onPieceChosen"> & {
	without: ElementKind | undefined;
}) {
	const chooseElement = (element: ElementKind) => {
		if (isDirectPlacementKind(element)) {
			onPieceChosen(element, DIRECT_PLACEMENT_SUBTYPE[element]);
		} else onKindChange(element);
	};
	return (
		<>
			<KindGrid title="Tracks" entries={CATEGORIES} onChoose={onKindChange} />
			<Separator className="my-2" />
			<KindGrid
				title="Elements"
				entries={ELEMENT_TYPES.filter(({ kind }) => kind !== without)}
				onChoose={chooseElement}
			/>
		</>
	);
}

function KindGrid<K extends string>({
	title,
	entries,
	onChoose,
}: {
	title: string;
	entries: { kind: K; label: string }[];
	onChoose: (kind: K) => void;
}) {
	return (
		<>
			<div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
				{title}
			</div>
			<div className="grid grid-cols-2 gap-1">
				{entries.map(({ kind, label }) => (
					<Button
						key={kind}
						variant="ghost"
						size="sm"
						className="justify-start"
						onClick={() => onChoose(kind)}
					>
						{label}
					</Button>
				))}
			</div>
		</>
	);
}
