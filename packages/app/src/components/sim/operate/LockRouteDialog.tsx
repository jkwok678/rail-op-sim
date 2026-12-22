import { Button } from "#/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import { keepRoute, lockRoute } from "#/lib/operateActions";
import { useOperateStore } from "#/store/operate-store";

export function LockRouteDialog() {
	const open = useOperateStore((s) => s.lockPrompt !== null);
	if (!open) return null;
	return (
		<Dialog open onOpenChange={(next) => !next && keepRoute()}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Lock this route?</DialogTitle>
					<DialogDescription>
						A train is too close to stop for this route. If you lock it, its
						signals go to danger at once. The train may not stop in time and
						could pass one. The track stays locked for two minutes.
					</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<Button autoFocus variant="outline" size="sm" onClick={keepRoute}>
						Keep route
					</Button>
					<Button
						variant="destructive"
						size="sm"
						onClick={() => void lockRoute()}
					>
						Lock route
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
