import { placement } from "#/editor/placement";
import { useTimetableStore } from "#/store/timetable-store";
import { TextField } from "./fields";

export function CommentDetail({ at, text }: { at: number; text: string }) {
	const updateComment = useTimetableStore((s) => s.updateComment);
	return (
		<div className="min-h-0 flex-1 overflow-y-auto p-2">
			<TextField
				label="Comment"
				value={text}
				placeholder="Trains to Barton"
				onCommit={(value) =>
					updateComment(at, value, placement.current?.map ?? null)
				}
			/>
		</div>
	);
}
