import type { Icon } from "@phosphor-icons/react";
import {
	Barricade,
	Bell,
	BellSlash,
	Fire,
	PhoneCall,
	Siren,
	TrafficSignal,
	TrainSimple,
	Warning,
	Wrench,
} from "@phosphor-icons/react";
import { useMemo } from "react";
import { Button } from "#/components/ui/button";
import {
	ATTENTION_LIGHTS,
	type AttentionLight,
	attentionLights,
} from "#/lib/attentionLights";
import { cn } from "#/lib/utils";
import { useEditorStore } from "#/store/editor-store";
import { useOperateStore } from "#/store/operate-store";

interface LightInfo {
	label: string;
	hint: string;
	icon: Icon;
	colour: string;
}

const LIGHTS: Record<AttentionLight, LightInfo> = {
	crash: {
		label: "Train crashed",
		hint: "A train has crashed.",
		icon: Fire,
		colour: "text-red-600 dark:text-red-400",
	},
	derail: {
		label: "Train derailed",
		hint: "A train has derailed.",
		icon: TrainSimple,
		colour: "text-red-600 dark:text-red-400",
	},
	spad: {
		label: "Signal passed at danger",
		hint: "A train has passed a signal at danger.",
		icon: Siren,
		colour: "text-yellow-600 dark:text-yellow-400",
	},
	failed: {
		label: "Train failed",
		hint: "A train has failed. Once it has stopped, take signaller control and repair it.",
		icon: Wrench,
		colour: "text-orange-600 dark:text-orange-400",
	},
	callOn: {
		label: "Train waiting to be called on",
		hint: "A train is waiting at a signal and can be called on.",
		icon: PhoneCall,
		colour: "text-fuchsia-600 dark:text-fuchsia-400",
	},
	signalStop: {
		label: "Train stopped at a signal",
		hint: "A train is stopped at a red signal.",
		icon: TrafficSignal,
		colour: "text-green-600 dark:text-green-400",
	},
	buffers: {
		label: "Train stopped at buffers",
		hint: "A train is stopped at buffers, off its timetable or unable to leave.",
		icon: Barricade,
		colour: "text-cyan-600 dark:text-cyan-400",
	},
	crossing: {
		label: "Level crossing left down",
		hint: "A level crossing was lowered by hand and has no route or train over it. Click it to raise it.",
		icon: Warning,
		colour: "text-amber-600 dark:text-amber-400",
	},
};

/**
 * why: RailOS §12 (InterfaceUnit.cpp:11034). The lights flash while a train needs
 * the signaller and the clock is running; pausing or the switch stops the
 * flashing but leaves them lit. The switch shows only while a light does, as in
 * RailOS. Flashing is CSS, so reduced motion keeps them steady.
 */
export function AttentionLights() {
	const view = useOperateStore((s) => s.view);
	const flash = useEditorStore((s) => s.flashWarnings);
	const toggleFlash = useEditorStore((s) => s.toggleFlashWarnings);
	const lit = useMemo(() => attentionLights(view), [view]);
	if (lit.size === 0) return null;
	const pulsing = flash && view?.run === "running";
	return (
		<div className="pointer-events-auto absolute left-4 top-16 z-10 flex flex-col items-center gap-1 rounded-xl border bg-background/90 p-1 shadow-sm backdrop-blur-sm">
			{ATTENTION_LIGHTS.filter((id) => lit.has(id)).map((id) => {
				const { label, hint, icon: LightIcon, colour } = LIGHTS[id];
				return (
					<span
						key={id}
						role="img"
						aria-label={label}
						title={hint}
						className={cn(
							"p-1",
							colour,
							pulsing && "motion-safe:animate-pulse",
						)}
					>
						<LightIcon aria-hidden weight="fill" className="size-5" />
					</span>
				);
			})}
			<Button
				variant="ghost"
				size="icon-xs"
				aria-label={flash ? "Stop lights flashing" : "Flash lights"}
				aria-pressed={!flash}
				title={flash ? "Stop the lights flashing" : "Make the lights flash"}
				onClick={toggleFlash}
			>
				{flash ? <BellSlash /> : <Bell />}
			</Button>
		</div>
	);
}
