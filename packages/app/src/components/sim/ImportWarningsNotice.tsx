import { useImportNoticeStore } from "#/store/import-notice-store";

/** why: an import can emit identical warning messages, so both warning surfaces share occurrence-counted keys and list markup. */
export function ImportWarningsList({
	summary,
	warnings,
}: {
	summary: string;
	warnings: readonly string[];
}) {
	const counts = new Map<string, number>();
	const items = warnings.map((text) => {
		const n = (counts.get(text) ?? 0) + 1;
		counts.set(text, n);
		return { key: `${text}#${n}`, text };
	});
	return (
		<details>
			<summary className="cursor-pointer text-amber-600 dark:text-amber-400">
				{summary}
			</summary>
			<ul className="mt-1 max-h-40 list-disc space-y-0.5 overflow-y-auto pl-4 text-muted-foreground">
				{items.map(({ key, text }) => (
					<li key={key}>{text}</li>
				))}
			</ul>
		</details>
	);
}

const IMPORT_TEXT = {
	verb: "imported",
	outcome: "parts RailOS could not hand over were left out.",
	show: "Show what was left out",
};
const EXPORT_TEXT = {
	verb: "exported",
	outcome: "parts a RailOS file cannot hold were changed or left out.",
	show: "Show what was changed or left out",
};

/** why: an import that skipped parts of a file must say so after the dialog that started it has closed. */
export function ImportWarningsNotice() {
	const fileNames = useImportNoticeStore((s) => s.fileNames);
	const warnings = useImportNoticeStore((s) => s.warnings);
	const text = useImportNoticeStore((s) =>
		s.exported ? EXPORT_TEXT : IMPORT_TEXT,
	);
	const dismiss = useImportNoticeStore((s) => s.dismiss);

	if (warnings.length === 0) return null;

	return (
		<div
			role="status"
			className="pointer-events-auto grid w-full max-w-md gap-1 rounded-xl border border-border bg-background/95 px-3 py-1.5 text-xs shadow-sm backdrop-blur-sm"
		>
			<div className="flex items-center gap-2">
				<span className="flex-1">
					{fileNames.join(" and ")} {text.verb} with{" "}
					{warnings.length === 1 ? "1 warning" : `${warnings.length} warnings`}:{" "}
					{text.outcome}
				</span>
				<button type="button" className="underline" onClick={dismiss}>
					Dismiss
				</button>
			</div>
			<ImportWarningsList summary={text.show} warnings={warnings} />
		</div>
	);
}
