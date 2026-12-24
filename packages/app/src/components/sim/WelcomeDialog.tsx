import type { Icon } from "@phosphor-icons/react";
import {
	Archive,
	ArrowCounterClockwise,
	ArrowLeft,
	ArrowsLeftRight,
	Clock,
	FolderOpen,
	GraduationCap,
	HandPalm,
	Path,
	Play,
	Train,
} from "@phosphor-icons/react";
import { formatSimTime } from "@rail-op-sim/shared";
import { useState } from "react";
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
import { Spinner } from "#/components/ui/spinner";
import { startBuildTutorial } from "#/lib/buildLesson";
import { startControlTutorial } from "#/lib/controlLesson";
import { pickFiles } from "#/lib/documentFile";
import { startPassTutorial } from "#/lib/passLesson";
import { showSaves } from "#/lib/savesActions";
import type { RestoredSession } from "#/lib/sessionActions";
import { startTimetableTutorial } from "#/lib/timetableLesson";
import { startTutorial } from "#/lib/tutorialActions";
import {
	errorText,
	type LoadedRailway,
	type LoadedTimetable,
	loadScenario,
	operateWith,
	RAILWAY_FILE_ACCEPT,
	readRailwayFile,
	readTimetableFile,
	resumeSession,
	startNewRailway,
	startTimetable,
	startTimetableOn,
	TIMETABLE_FILE_ACCEPT,
	type WelcomeResult,
} from "#/lib/welcomeActions";
import { SCENARIOS, type Scenario } from "#/scenarios";
import { useEditorStore } from "#/store/editor-store";
import { timetableBlockedReason } from "#/store/mode-store";
import { useWelcomeStore } from "#/store/welcome-store";

const MODE_LABEL = {
	railway: "Building a railway",
	timetable: "Writing a timetable",
	operate: "Operating",
} as const;

/**
 * why: every choice runs through `finish`, so a refusal keeps the dialog open
 * with its reason and anything else closes it. Closing without a choice
 * resumes, so the autosave is never dropped by a stray Escape.
 */
export function WelcomeDialog() {
	const open = useWelcomeStore((s) => s.open);
	const step = useWelcomeStore((s) => s.step);
	const booted = useWelcomeStore((s) => s.booted);
	const resume = useWelcomeStore((s) => s.resume);
	const setStep = useWelcomeStore((s) => s.setStep);
	const close = useWelcomeStore((s) => s.close);
	const prompt = usePromptHost("welcome");
	const [error, setError] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);

	const finish = (result: WelcomeResult) => {
		if (result.ok) {
			setError(null);
			close();
			return;
		}
		setError(result.message);
	};

	/** why: the buttons stay enabled, so keeping your work puts focus back on the choice you came from. */
	const choose = async (work: () => Promise<WelcomeResult>) => {
		setError(null);
		try {
			finish(await work());
		} catch (err) {
			setError(errorText(err));
		}
	};

	/** why: a picker or a lazy import is awaited here, so a second click cannot start another load meanwhile. */
	const run = async (work: () => Promise<WelcomeResult>) => {
		setBusy(true);
		await choose(work);
		setBusy(false);
	};

	const go = (next: typeof step) => {
		setError(null);
		setStep(next);
	};

	/** why: before boot the autosave has not been read, so closing then would lose the resume. */
	const onOpenChange = (next: boolean) => {
		if (next || !booted || prompt.dismiss()) return;
		if (resume) resumeSession(resume);
		setError(null);
		close();
	};

	const disabled = !booted || busy;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				className="sm:max-w-2xl"
				// why: Escape must close this dialog and stop, not also run the editor's Escape cascade.
				onEscapeKeyDown={(e) => e.stopPropagation()}
				{...prompt.dialogProps}
			>
				<ReplaceWorkStep host="welcome">
					{step === "home" ? (
						<HomeStep
							disabled={disabled}
							resume={resume}
							onResume={() => {
								if (resume) resumeSession(resume);
								finish({ ok: true });
							}}
							onRailway={() => void choose(startNewRailway)}
							onTimetable={() => go("timetable")}
							onOperate={() => go("operate")}
							onTutorial={() => go("tutorials")}
						/>
					) : null}
					{step === "timetable" ? (
						<TimetableStep
							disabled={disabled}
							onBack={() => go("home")}
							onCurrent={() => void choose(startTimetable)}
							onOpenFile={() =>
								void run(async () => {
									const railway = await pickRailway();
									return railway
										? startTimetableOn(railway)
										: { ok: false, message: null };
								})
							}
						/>
					) : null}
					{step === "operate" ? (
						<OperateStep
							disabled={disabled}
							onBack={() => go("home")}
							onScenario={(scenario, timetableId) =>
								void run(async () => {
									const { railway, timetable } = await loadScenario(
										scenario,
										timetableId,
									);
									return operateWith(railway, timetable);
								})
							}
							onFiles={(railway, timetable) =>
								void choose(() => operateWith(railway, timetable))
							}
							onError={setError}
						/>
					) : null}
					{step === "tutorials" ? (
						<TutorialsStep
							disabled={disabled}
							onBack={() => go("home")}
							onStart={(start) => void run(start)}
						/>
					) : null}
					<DialogStatus error={error} booted={booted} />
				</ReplaceWorkStep>
			</DialogContent>
		</Dialog>
	);
}

function DialogStatus({
	error,
	booted,
}: {
	error: string | null;
	booted: boolean;
}) {
	return (
		<>
			{error ? (
				<p role="alert" className="text-xs text-destructive">
					{error}
				</p>
			) : null}
			{!booted ? (
				<p className="flex items-center gap-2 text-muted-foreground">
					<Spinner /> Getting the editor ready…
				</p>
			) : null}
		</>
	);
}

async function pickRailway(): Promise<LoadedRailway | null> {
	const [file, ...others] = (await pickFiles(RAILWAY_FILE_ACCEPT)) ?? [];
	return file ? readRailwayFile(file, ...others) : null;
}

function ChoiceCard({
	Icon,
	title,
	description,
	disabled,
	onClick,
}: {
	Icon: Icon;
	title: string;
	description: string;
	disabled: boolean;
	onClick: () => void;
}) {
	return (
		<button
			type="button"
			disabled={disabled}
			onClick={onClick}
			className="flex flex-col items-start gap-1.5 border border-border bg-background p-3 text-left outline-none transition-colors hover:bg-muted focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
		>
			<Icon className="size-5 text-primary" />
			<span className="text-sm font-medium text-foreground">{title}</span>
			<span className="text-muted-foreground">{description}</span>
		</button>
	);
}

function HomeStep({
	disabled,
	resume,
	onResume,
	onRailway,
	onTimetable,
	onOperate,
	onTutorial,
}: {
	disabled: boolean;
	resume: RestoredSession | null;
	onResume: () => void;
	onRailway: () => void;
	onTimetable: () => void;
	onOperate: () => void;
	onTutorial: () => void;
}) {
	return (
		<>
			<DialogHeader>
				<DialogTitle className="text-base">Rail Ops Sim</DialogTitle>
				<DialogDescription>
					Build a railway, write its timetable, then run it as the signaller.
				</DialogDescription>
			</DialogHeader>
			{resume ? (
				<ResumeCard resume={resume} disabled={disabled} onResume={onResume} />
			) : null}
			<div className="grid gap-2 sm:grid-cols-3">
				<ChoiceCard
					Icon={Path}
					title="Build a railway"
					description="Start with an empty map and lay track, signals and stations."
					disabled={disabled}
					onClick={onRailway}
				/>
				<ChoiceCard
					Icon={Clock}
					title="Build a timetable"
					description="Write the services that run on a finished railway."
					disabled={disabled}
					onClick={onTimetable}
				/>
				<ChoiceCard
					Icon={Train}
					title="Operate a railway"
					description="Set routes and run trains to time on a ready-made or uploaded railway."
					disabled={disabled}
					onClick={onOperate}
				/>
			</div>
			<div className="flex gap-2">
				<Button
					variant="outline"
					size="sm"
					disabled={disabled}
					onClick={onTutorial}
				>
					<GraduationCap />
					Tutorials
				</Button>
				<Button
					variant="outline"
					size="sm"
					disabled={disabled}
					onClick={() => void showSaves()}
				>
					<Archive />
					Saves…
				</Button>
			</div>
			{resume ? (
				<p className="text-muted-foreground">
					Building or loading something new replaces the work you can resume.
					You will be asked first.
				</p>
			) : null}
		</>
	);
}

function ResumeCard({
	resume,
	disabled,
	onResume,
}: {
	resume: RestoredSession;
	disabled: boolean;
	onResume: () => void;
}) {
	const saved = new Date(resume.savedAt).toLocaleString([], {
		dateStyle: "medium",
		timeStyle: "short",
	});
	const clock = resume.operate
		? ` at ${formatSimTime(resume.operate.state.time, true)}`
		: "";
	return (
		<div className="flex items-center justify-between gap-3 border border-primary/40 bg-primary/5 p-3">
			<div className="flex items-start gap-2">
				<ArrowCounterClockwise className="mt-0.5 size-5 text-primary" />
				<div>
					<p className="text-sm font-medium">Resume where you left off</p>
					<p className="text-muted-foreground">
						{MODE_LABEL[resume.mode]}
						{clock} · saved {saved}
					</p>
				</div>
			</div>
			<Button size="sm" disabled={disabled} onClick={onResume}>
				Resume
			</Button>
		</div>
	);
}

function StepHeader({
	title,
	description,
	onBack,
}: {
	title: string;
	description: string;
	onBack: () => void;
}) {
	return (
		<DialogHeader>
			<div className="flex items-center gap-1">
				<Button
					variant="ghost"
					size="icon-xs"
					onClick={onBack}
					aria-label="Back"
				>
					<ArrowLeft />
				</Button>
				<DialogTitle className="text-base">{title}</DialogTitle>
			</div>
			<DialogDescription>{description}</DialogDescription>
		</DialogHeader>
	);
}

interface Tutorial {
	Icon: Icon;
	title: string;
	description: string;
	start: () => Promise<WelcomeResult>;
}

/** why: in the order each one leads on to the next. */
const TUTORIALS: readonly Tutorial[] = [
	{
		Icon: Train,
		title: "Run a railway",
		description:
			"Set routes for one train on a small ready-made railway. Start here.",
		start: startTutorial,
	},
	{
		Icon: Path,
		title: "Build a railway",
		description:
			"Lay a line with one station and two signals, from an empty map.",
		start: () => startBuildTutorial(),
	},
	{
		Icon: Clock,
		title: "Write a timetable",
		description: "Add one train to a railway, then open Operate and run it.",
		start: () => startTimetableTutorial(),
	},
	{
		Icon: ArrowsLeftRight,
		title: "Pass two trains",
		description:
			"Bring trains from both ends of a single line past each other at a station.",
		start: () => startPassTutorial(),
	},
	{
		Icon: HandPalm,
		title: "Take control of a train",
		description:
			"Drive a train past a red signal by hand, then give it back to its timetable.",
		start: () => startControlTutorial(),
	},
];

function TutorialsStep({
	disabled,
	onBack,
	onStart,
}: {
	disabled: boolean;
	onBack: () => void;
	onStart: (start: () => Promise<WelcomeResult>) => void;
}) {
	return (
		<>
			<StepHeader
				title="Tutorials"
				description="A few minutes each, best done in order. Every step waits until you have done it."
				onBack={onBack}
			/>
			<div className="grid gap-2 sm:grid-cols-2">
				{TUTORIALS.map(({ Icon, title, description, start }, index) => (
					<ChoiceCard
						key={title}
						Icon={Icon}
						title={`${index + 1}. ${title}`}
						description={description}
						disabled={disabled}
						onClick={() => onStart(start)}
					/>
				))}
			</div>
		</>
	);
}

function TimetableStep({
	disabled,
	onBack,
	onCurrent,
	onOpenFile,
}: {
	disabled: boolean;
	onBack: () => void;
	onCurrent: () => void;
	onOpenFile: () => void;
}) {
	const trackStatus = useEditorStore((s) => s.trackStatus);
	const blocked = timetableBlockedReason(trackStatus);
	return (
		<>
			<StepHeader
				title="Build a timetable"
				description="A timetable runs on a complete railway: every element named and directed. It starts empty."
				onBack={onBack}
			/>
			<div className="grid gap-2 sm:grid-cols-2">
				<ChoiceCard
					Icon={Path}
					title="Use the current railway"
					description={
						blocked ??
						`${trackStatus?.total.toLocaleString() ?? 0} track elements, ready for services.`
					}
					disabled={disabled || blocked !== null}
					onClick={onCurrent}
				/>
				<ChoiceCard
					Icon={FolderOpen}
					title="Open a railway file"
					description="A saved railway (.json or .yaml) or a RailOS railway (.rly)."
					disabled={disabled}
					onClick={onOpenFile}
				/>
			</div>
		</>
	);
}

function OperateStep({
	disabled,
	onBack,
	onScenario,
	onFiles,
	onError,
}: {
	disabled: boolean;
	onBack: () => void;
	onScenario: (scenario: Scenario, timetableId: string) => void;
	onFiles: (railway: LoadedRailway, timetable: LoadedTimetable) => void;
	onError: (message: string | null) => void;
}) {
	return (
		<>
			<StepHeader
				title="Operate a railway"
				description="Pick a ready-made railway, or upload your own railway and timetable."
				onBack={onBack}
			/>
			<section aria-label="Ready-made railways" className="grid gap-2">
				{SCENARIOS.map((scenario) => (
					<ScenarioCard
						key={scenario.id}
						scenario={scenario}
						disabled={disabled}
						onPlay={(timetableId) => onScenario(scenario, timetableId)}
					/>
				))}
			</section>
			<UploadCard disabled={disabled} onFiles={onFiles} onError={onError} />
		</>
	);
}

function ScenarioCard({
	scenario,
	disabled,
	onPlay,
}: {
	scenario: Scenario;
	disabled: boolean;
	onPlay: (timetableId: string) => void;
}) {
	const [timetableId, setTimetableId] = useState(scenario.defaultTimetable);
	const selectId = `scenario-${scenario.id}-timetable`;
	return (
		<article
			aria-label={scenario.name}
			className="grid gap-2 border border-border bg-background p-3"
		>
			<div>
				<h3 className="text-sm font-medium">{scenario.name}</h3>
				<p className="text-muted-foreground">{scenario.description}</p>
				<p className="text-[11px] text-muted-foreground">{scenario.credit}</p>
			</div>
			<div className="flex flex-wrap items-center gap-2">
				<label htmlFor={selectId} className="text-muted-foreground">
					Timetable
				</label>
				<select
					id={selectId}
					value={timetableId}
					disabled={disabled}
					onChange={(e) => setTimetableId(e.target.value)}
					className="h-7 min-w-0 flex-1 border border-border bg-background px-2 text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
				>
					{scenario.timetables.map((t) => (
						<option key={t.id} value={t.id}>
							{t.label} · {t.services} services
						</option>
					))}
				</select>
				<Button
					size="sm"
					disabled={disabled}
					onClick={() => onPlay(timetableId)}
				>
					<Play />
					Play
				</Button>
			</div>
		</article>
	);
}

function UploadCard({
	disabled,
	onFiles,
	onError,
}: {
	disabled: boolean;
	onFiles: (railway: LoadedRailway, timetable: LoadedTimetable) => void;
	onError: (message: string | null) => void;
}) {
	const [railway, setRailway] = useState<LoadedRailway | null>(null);
	const [timetable, setTimetable] = useState<LoadedTimetable | null>(null);

	/** why: each file is read as soon as it is picked, so a bad one is named before Operate is pressed. */
	const pick = async <T,>(
		accept: string,
		read: (file: File, ...others: File[]) => Promise<T>,
		store: (picked: T) => void,
	) => {
		onError(null);
		try {
			const [file, ...others] = (await pickFiles(accept)) ?? [];
			if (file) store(await read(file, ...others));
		} catch (err) {
			onError(errorText(err));
		}
	};

	return (
		<section
			aria-label="Your own railway"
			className="grid gap-2 border border-dashed border-border p-3"
		>
			<div>
				<h3 className="text-sm font-medium">Upload your own</h3>
				<p className="text-muted-foreground">
					A saved railway and timetable (.json or .yaml), or a RailOS .rly and
					.ttb. Pick any images a .rly uses along with it.
				</p>
			</div>
			<div className="flex flex-wrap items-center gap-2">
				<Button
					variant="outline"
					size="sm"
					disabled={disabled}
					onClick={() =>
						void pick(RAILWAY_FILE_ACCEPT, readRailwayFile, setRailway)
					}
				>
					<Path />
					{railway ? railway.name : "Railway…"}
				</Button>
				<Button
					variant="outline"
					size="sm"
					disabled={disabled}
					onClick={() =>
						void pick(TIMETABLE_FILE_ACCEPT, readTimetableFile, setTimetable)
					}
				>
					<Clock />
					{timetable ? timetable.name : "Timetable…"}
				</Button>
				<Button
					size="sm"
					className="ml-auto"
					disabled={disabled || !railway || !timetable}
					onClick={() => {
						if (railway && timetable) onFiles(railway, timetable);
					}}
				>
					<Play />
					Operate
				</Button>
			</div>
		</section>
	);
}
