import type { ToolContext } from "#/editor/tools/Tool";

/** why: an area holds every kind of piece, so an edit to it redraws every layer. */
export function commitArea<T>(
	ctx: ToolContext,
	label: string,
	edit: () => T,
): T {
	const { map, layers } = ctx;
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
	layers.track.sync(map);
	layers.element.sync(map);
	layers.text.sync(map);
	layers.picture.sync(map);
	layers.linkHighlight.sync(map);
	layers.trackColor.sync(map);
	layers.direction.sync(map);
	ctx.publishTrackStatus();
	return result;
}
