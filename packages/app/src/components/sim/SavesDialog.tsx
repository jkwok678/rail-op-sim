import { PencilSimple, Trash } from "@phosphor-icons/react";
import { useId, useState } from "react";
import { MODE_LABEL } from "#/components/sim/ModeGateNotice";
import {
	ReplaceWorkStep,
	usePromptHost,
} from "#/components/sim/ReplaceWorkPrompt";
import { Button } from "#/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import { Input } from "#/components/ui/input";
import { Spinner } from "#/components/ui/spinner";
import { useReturnFocus } from "#/hooks/useReturnFocus";
import type { SaveRecord } from "#/lib/db";
import { openSave, remove, rename, saveAs } from "#/lib/savesActions";
import { type SaveStep, useSavesStore } from "#/store/saves-store";

export function SavesDialog() {
	const open = useSavesStore((s) => s.open);
	const step = useSavesStore((s) => s.step);
	const setStep = useSavesStore((s) => s.setStep);
	const close = useSavesStore((s) => s.close);
	const prompt = usePromptHost("saves");
	const returnFocus = useReturnFocus();

	return (
		<Dialog
			open={open}
			onOpenChange={(next) => {
				if (!next && !prompt.dismiss()) close();
			}}
		>
			<DialogContent
				className="sm:max-w-lg"
				onEscapeKeyDown={(e) => {
					// why: Escape must not also run the editor's Escape cascade, and it backs out of a rename or a question before it closes the dialog.
					e.stopPropagation();
					if (!step) return;
					e.preventDefault();
					setStep(null);
				}}
				{...returnFocus}
				{...prompt.dialogProps}
			>
				<ReplaceWorkStep host="saves">
					<DialogHeader>
						<DialogTitle>Saves</DialogTitle>
						<DialogDescription>
							Saves are copies kept in this browser. Opening one does not change
							it.
						</DialogDescription>
					</DialogHeader>
					<NameForm
						label="Save current work as"
						action="Save"
						onSubmit={(name) => void saveAs(name)}
						onEdit={() => setStep(null)}
					/>
					{step?.kind === "replace" ? (
						<Question
							text={`There is already a save called “${step.name}”.`}
							confirm="Replace"
							onConfirm={() => void saveAs(step.name, true)}
						/>
					) : null}
					<SavesList />
					<SavesStatus />
				</ReplaceWorkStep>
			</DialogContent>
		</Dialog>
	);
}

function NameForm({
	label,
	initial = "",
	action,
	onSubmit,
	onCancel,
	onEdit,
}: {
	label: string;
	initial?: string;
	action: string;
	onSubmit: (name: string) => void;
	onCancel?: () => void;
	onEdit?: () => void;
}) {
	const [name, setName] = useState(initial);
	const id = useId();
	return (
		<form
			className="grid min-w-0 flex-1 gap-1.5"
			onSubmit={(e) => {
				e.preventDefault();
				onSubmit(name);
			}}
		>
			<label htmlFor={id} className="font-medium text-muted-foreground">
				{label}
			</label>
			<div className="flex items-center gap-2">
				<Input
					id={id}
					autoComplete="off"
					// why: only a form that replaced the button just pressed. On open, Radix must see focus outside to know where to return it.
					autoFocus={onCancel !== undefined}
					value={name}
					onChange={(e) => {
						onEdit?.();
						setName(e.target.value);
					}}
				/>
				{onCancel ? (
					<Button type="button" variant="outline" size="sm" onClick={onCancel}>
						Cancel
					</Button>
				) : null}
				<Button type="submit" size="sm">
					{action}
				</Button>
			</div>
		</form>
	);
}

function Question({
	text,
	confirm,
	onConfirm,
}: {
	text: string;
	confirm: string;
	onConfirm: () => void;
}) {
	const setStep = useSavesStore((s) => s.setStep);
	return (
		<fieldset
			aria-label={text}
			className="m-0 flex min-w-0 flex-1 items-center gap-2 border border-destructive/30 bg-destructive/5 p-2"
		>
			<span className="min-w-0 flex-1 break-words">{text}</span>
			<Button
				variant="outline"
				size="sm"
				autoFocus
				onClick={() => setStep(null)}
			>
				Cancel
			</Button>
			<Button variant="destructive" size="sm" onClick={onConfirm}>
				{confirm}
			</Button>
		</fieldset>
	);
}

function SavesList() {
	const saves = useSavesStore((s) => s.saves);
	const step = useSavesStore((s) => s.step);
	if (!saves) return null;
	if (saves.length === 0) {
		return <p className="text-muted-foreground">You have no saves yet.</p>;
	}
	return (
		<ul
			aria-label="Your saves"
			className="max-h-72 divide-y divide-border overflow-y-auto border border-border"
		>
			{saves.map((save) => (
				<li key={save.id} className="flex items-center gap-2 p-2">
					<SaveRow
						save={save}
						asking={step?.id === save.id ? step.kind : null}
					/>
				</li>
			))}
		</ul>
	);
}

function SaveRow({
	save,
	asking,
}: {
	save: SaveRecord;
	asking: SaveStep["kind"] | null;
}) {
	const setStep = useSavesStore((s) => s.setStep);
	if (asking === "rename") {
		return (
			<NameForm
				label={`New name for ${save.name}`}
				initial={save.name}
				action="Rename"
				onSubmit={(name) => void rename(save, name)}
				onCancel={() => setStep(null)}
			/>
		);
	}
	if (asking === "delete") {
		return (
			<Question
				text={`Delete “${save.name}”?`}
				confirm="Delete"
				onConfirm={() => void remove(save)}
			/>
		);
	}
	const saved = new Date(save.updatedAt).toLocaleString([], {
		dateStyle: "medium",
		timeStyle: "short",
	});
	return (
		<>
			<div className="min-w-0 flex-1">
				<p className="truncate font-medium" title={save.name}>
					{save.name}
				</p>
				<p className="text-muted-foreground">
					{MODE_LABEL[save.mode]} · saved {saved}
				</p>
			</div>
			<Button
				variant="outline"
				size="sm"
				aria-label={`Open ${save.name}`}
				onClick={() => void openSave(save)}
			>
				Open
			</Button>
			<Button
				variant="ghost"
				size="icon-sm"
				aria-label={`Rename ${save.name}`}
				title="Rename"
				onClick={() =>
					setStep({ kind: "rename", id: save.id, name: save.name })
				}
			>
				<PencilSimple />
			</Button>
			<Button
				variant="ghost"
				size="icon-sm"
				aria-label={`Delete ${save.name}`}
				title="Delete"
				onClick={() =>
					setStep({ kind: "delete", id: save.id, name: save.name })
				}
			>
				<Trash />
			</Button>
		</>
	);
}

function SavesStatus() {
	const loading = useSavesStore((s) => s.saves === null && s.problem === null);
	const busy = useSavesStore((s) => s.busy);
	const problem = useSavesStore((s) => s.problem);
	const notice = useSavesStore((s) => s.notice);
	return (
		<>
			{problem ? (
				<p role="alert" className="text-xs text-destructive">
					{problem}
				</p>
			) : null}
			<p
				role="status"
				className="flex items-center gap-2 text-muted-foreground empty:hidden"
			>
				{loading || busy ? (
					<>
						<Spinner /> {loading ? "Reading your saves…" : "Working…"}
					</>
				) : (
					notice
				)}
			</p>
		</>
	);
}
