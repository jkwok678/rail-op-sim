import { Button } from "#/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import { useOperateStore } from "#/store/operate-store";
import { quietSimCommand } from "#/store/sim-bridge";

/** why: the engine has already stopped the clock, and carries on by itself once this is closed. */
export function SimMessageDialog() {
	const message = useOperateStore((s) => s.view?.message ?? null);
	const started = useOperateStore((s) => s.view?.run !== "prestart");
	if (!message) return null;
	const close = () =>
		void quietSimCommand({ type: "acknowledge", id: message.id });
	return (
		<Dialog key={message.id} open onOpenChange={(next) => !next && close()}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>
						{started ? "The clock has stopped" : "Message"}
					</DialogTitle>
					<DialogDescription>{message.text}</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<Button autoFocus size="sm" onClick={close}>
						OK
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
