import type { ToolContext } from "#/editor/tools/Tool";

/** why: a linked pair, a label and a direction can all reach past the cell that changed. */
export function syncLayersOverTrack({ map, layers }: ToolContext): void {
	layers.element.sync(map);
	layers.text.sync(map);
	layers.linkHighlight.sync(map);
	layers.trackColor.sync(map);
	layers.direction.sync(map);
}

/** why: an area holds every kind of piece, so an edit to it redraws every layer. */
export function commitArea<T>(
	ctx: ToolContext,
	label: string,
	edit: () => T,
): T {
	const result = ctx.commit(
		label,
		{
			track: true,
			element: true,
			text: true,
			picture: true,
			linkHighlight: true,
			trackColor: true,
			direction: true,
			status: true,
		},
		edit,
	);
	ctx.layers.track.sync(ctx.map);
	ctx.layers.picture.sync(ctx.map);
	syncLayersOverTrack(ctx);
	ctx.publishTrackStatus();
	return result;
}
