import { ArrowSquareIn } from "@phosphor-icons/react";
import { useState } from "react";
import { ImportWarningsList } from "#/components/sim/ImportWarningsNotice";
import {
	ReplaceWorkStep,
	usePromptHost,
} from "#/components/sim/ReplaceWorkPrompt";
import { Button } from "#/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import { type DocumentFileFormat, saveProblem } from "#/lib/documentFile";
import {
	convertRailosFiles,
	downloadRailosImport,
	openRailosImport,
	pickRailosFiles,
	type RailosImport,
	railosDownloadNames,
} from "#/lib/railosImport";
import { useEditorStore } from "#/store/editor-store";
import { useModeStore } from "#/store/mode-store";
import { useTimetableStore } from "#/store/timetable-store";

type State =
	| { step: "pick" }
	| { step: "error"; message: string }
	| { step: "converted"; result: RailosImport; problem: string | null };

const LABEL = "Import from RailOS (.rly / .ttb)";

const FORMATS: { format: DocumentFileFormat; label: string }[] = [
	{ format: "json", label: "JSON" },
	{ format: "yaml", label: "YAML" },
];

/** why: nothing is written until the user opens or downloads the conversion, so a bad file or a cancelled pick leaves the session as it was. */
export function RailosImportControl() {
	const mode = useModeStore((s) => s.mode);
	const prompt = usePromptHost("railosImport");
	const [open, setOpen] = useState(false);
	const [state, setState] = useState<State>({ step: "pick" });
	const [format, setFormat] = useState<DocumentFileFormat>(
		() => useEditorStore.getState().saveFormat,
	);
	if (mode === "operate") return null;

	const openDialog = () => {
		setFormat(useEditorStore.getState().saveFormat);
		setOpen(true);
	};

	const choose = async () => {
		try {
			const files = await pickRailosFiles();
			if (!files) return;
			setState({
				step: "converted",
				result: convertRailosFiles(files),
				problem: null,
			});
		} catch (err) {
			setState({
				step: "error",
				message: err instanceof Error ? err.message : String(err),
			});
		}
	};

	const download = async (result: RailosImport) => {
		let problem: string | null = null;
		try {
			await downloadRailosImport(result, format);
		} catch (err) {
			problem = saveProblem(err);
		}
		// why: other files may have been chosen while this one was being written.
		setState((s) =>
			s.step === "converted" && s.result === result ? { ...s, problem } : s,
		);
	};

	const openInEditor = async (result: RailosImport) => {
		const opened = await openRailosImport(result, format);
		if (!opened.replaced) return;
		useTimetableStore.getState().setLoadError(opened.problem);
		setOpen(false);
	};

	const onOpenChange = (next: boolean) => {
		if (!next && prompt.dismiss()) return;
		setOpen(next);
		if (!next) setState({ step: "pick" });
	};

	const problem =
		state.step === "error"
			? state.message
			: state.step === "converted"
				? state.problem
				: null;
	const formatLabel = format === "yaml" ? "YAML" : "JSON";

	return (
		<>
			<Button
				variant="ghost"
				size="icon-xs"
				onClick={openDialog}
				aria-label={LABEL}
				title={LABEL}
			>
				<ArrowSquareIn />
			</Button>
			<Dialog open={open} onOpenChange={onOpenChange}>
				<DialogContent
					// why: Escape must close this dialog and stop, not also run the editor's Escape cascade.
					onEscapeKeyDown={(e) => e.stopPropagation()}
					// why: whether it is open is known only here, so the editor's shortcuts cannot be switched off for it.
					onKeyDown={(e) => e.stopPropagation()}
					{...prompt.dialogProps}
				>
					<ReplaceWorkStep host="railosImport">
						<DialogHeader>
							<DialogTitle>Import from RailOS</DialogTitle>
							<DialogDescription>
								Convert a RailOS railway (.rly), timetable (.ttb), or both.
								Select both files together to convert them as a pair, and with
								them any images the railway uses as pictures.
							</DialogDescription>
						</DialogHeader>
						{state.step === "converted" ? (
							<ConvertedSummary
								result={state.result}
								format={format}
								onFormatChange={setFormat}
							/>
						) : null}
						{problem !== null ? (
							<p role="alert" className="text-xs text-destructive">
								{problem}
							</p>
						) : null}
						<DialogFooter>
							<Button variant="outline" size="sm" onClick={() => void choose()}>
								{state.step === "converted"
									? "Choose other files…"
									: "Choose files…"}
							</Button>
							{state.step === "converted" ? (
								<>
									<Button
										variant="outline"
										size="sm"
										onClick={() => void download(state.result)}
									>
										Download {formatLabel}
									</Button>
									<Button
										size="sm"
										onClick={() => void openInEditor(state.result)}
									>
										Open in editor
									</Button>
								</>
							) : null}
						</DialogFooter>
					</ReplaceWorkStep>
				</DialogContent>
			</Dialog>
		</>
	);
}

function ConvertedSummary({
	result,
	format,
	onFormatChange,
}: {
	result: RailosImport;
	format: DocumentFileFormat;
	onFormatChange: (format: DocumentFileFormat) => void;
}) {
	const names = railosDownloadNames(result, format);
	return (
		<div className="space-y-2 text-xs">
			<div className="flex items-center justify-between gap-2">
				<span id="railos-format-label" className="text-muted-foreground">
					Output format
				</span>
				<fieldset
					className="m-0 flex items-center gap-1 border-0 p-0"
					aria-labelledby="railos-format-label"
				>
					{FORMATS.map(({ format: option, label }) => (
						<label
							key={option}
							className={`cursor-pointer px-1.5 py-0.5 has-focus-visible:ring-1 has-focus-visible:ring-ring ${
								format === option
									? "bg-muted text-foreground"
									: "text-muted-foreground hover:text-foreground"
							}`}
						>
							<input
								type="radio"
								name="railos-output-format"
								value={option}
								checked={format === option}
								onChange={() => onFormatChange(option)}
								className="sr-only"
							/>
							{label}
						</label>
					))}
				</fieldset>
			</div>
			<ul className="space-y-1">
				{result.railway ? (
					<li>
						<span className="font-medium">{result.railway.name}</span> →{" "}
						{names.railway} — {result.railway.summary}
					</li>
				) : null}
				{result.timetable ? (
					<li>
						<span className="font-medium">{result.timetable.name}</span> →{" "}
						{names.timetable} — {result.timetable.summary}
					</li>
				) : null}
			</ul>
			{result.warnings.length > 0 ? (
				<ImportWarningsList
					summary={
						result.warnings.length === 1
							? "1 warning"
							: `${result.warnings.length} warnings`
					}
					warnings={result.warnings}
				/>
			) : null}
		</div>
	);
}
