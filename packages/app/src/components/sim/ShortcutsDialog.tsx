import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "#/components/ui/dialog";
import { KbdGroup } from "#/components/ui/kbd";
import { useHydrated } from "#/hooks/useHydrated";
import {
	isPlatformDependent,
	SHORTCUT_GROUPS,
	shortcutKeys,
	shortcutsInGroup,
} from "#/lib/shortcuts";
import { useEditorStore } from "#/store/editor-store";

/** why: the list is the shortcut registry itself, so there is no second list to keep in step. */
export function ShortcutsDialog() {
	const showShortcuts = useEditorStore((s) => s.showShortcuts);
	const setShortcuts = useEditorStore((s) => s.setShortcuts);

	// why: Mod is ⌘ or Ctrl by platform, which the server cannot know, so the badge waits until mount to avoid a hydration mismatch.
	const mounted = useHydrated();

	return (
		<Dialog open={showShortcuts} onOpenChange={setShortcuts}>
			<DialogContent
				className="sm:max-w-lg"
				// why: Radix dismisses on Escape from a capture listener, and without a stop the global Escape would also cancel the tool gesture underneath.
				onEscapeKeyDown={(e) => e.stopPropagation()}
			>
				<DialogHeader>
					<DialogTitle>Keyboard shortcuts</DialogTitle>
					<DialogDescription>
						Hold Space or use the arrow keys to pan; scroll to zoom.
					</DialogDescription>
				</DialogHeader>

				<div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
					{SHORTCUT_GROUPS.map((group) => (
						<section key={group}>
							<h3 className="mb-1 font-medium text-muted-foreground text-[10px] uppercase tracking-wide">
								{group}
							</h3>
							<dl className="space-y-1">
								{shortcutsInGroup(group).map((shortcut) => (
									<div
										key={shortcut.id}
										className="flex items-baseline justify-between gap-3"
									>
										{/* why: a dotted leader ties each label to its keys across the two-column gap. */}
										<dt className="shrink text-muted-foreground">
											{shortcut.label}
										</dt>
										<span
											aria-hidden
											className="min-w-3 flex-1 translate-y-[-0.2em] border-border border-b border-dotted"
										/>
										<dd className="shrink-0">
											<KbdGroup
												keys={
													isPlatformDependent(shortcut.id) && !mounted
														? []
														: shortcutKeys(shortcut.id)
												}
											/>
										</dd>
									</div>
								))}
							</dl>
						</section>
					))}
				</div>
			</DialogContent>
		</Dialog>
	);
}
