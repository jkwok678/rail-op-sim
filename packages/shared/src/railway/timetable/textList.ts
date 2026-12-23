import { formatSimTime } from "./time";
import type { Timetable } from "./types";
import { type CellLookup, workingLines } from "./workingLines";
import { workingsOf } from "./workings";

/** why: RailOS heads both its list and its spreadsheet with this line. Its railway title is left out, as our railways have none. */
export const listHeading = ({ title, startTime }: Timetable): string =>
	`${title ? `Timetable: ${title};  ` : ""}Start time: ${formatSimTime(startTime)}`;

/** why: the layout of RailOS's chronological timetable. The sort keeps list order for lines at one time. */
export function timetableTextList(
	timetable: Timetable,
	lookup: CellLookup,
): string {
	const lines = workingsOf(timetable)
		.flatMap((working) =>
			workingLines(working, lookup).map(({ time, words, otherHeadcode }) => ({
				time,
				text: [formatSimTime(time), working.headcode, words, otherHeadcode]
					.filter((part) => part !== null)
					.join(" "),
			})),
		)
		.sort((a, b) => a.time - b.time);
	return [
		listHeading(timetable),
		"",
		...lines.map((line) => line.text),
		"",
	].join("\n");
}
