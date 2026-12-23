import { toCsv } from "../../util/csv";
import { listHeading } from "./textList";
import { formatSimTime } from "./time";
import type { Service, Timetable } from "./types";
import {
	type CellLookup,
	type WorkingLine,
	workingLines,
} from "./workingLines";
import { type Working, workingsOf } from "./workings";

/** why: as RailOS, which leaves out a figure of nought, and describes no train that has no description. */
function trainText({ description, train }: Service): string {
	if (!description || !train) return description ?? "";
	const figures: [number, (whole: number) => string][] = [
		[train.massTonnes, (n) => `Mass ${n}Te`],
		[train.powerKw, (n) => `Power ${n}kW`],
		[train.brakeForceTonnes, (n) => `Brake force ${n}Te`],
		[train.maxSpeedKmh, (n) => `Maximum speed ${n} km/h`],
	];
	return [
		description,
		...figures.flatMap(([value, words]) =>
			value > 0 ? [words(Math.round(value))] : [],
		),
	].join("; ");
}

function timeText({ time, otherHeadcode, endsShuttle }: WorkingLine): string {
	const at = formatSimTime(time);
	if (endsShuttle) return `End at ${at}`;
	return otherHeadcode ? `${otherHeadcode} at ${at}` : at;
}

function serviceRows(
	service: Service,
	runs: Working[],
	lookup: CellLookup,
): string[][] {
	const columns = runs.map((run) => workingLines(run, lookup));
	const [firstRun = []] = columns;
	return [
		[trainText(service)],
		["", ...runs.map((run) => run.headcode)],
		[],
		...firstRun.map(({ words }, row) => [
			words,
			...columns.map((lines) => {
				const line = lines[row];
				return line ? timeText(line) : "";
			}),
		]),
		[],
		[],
	];
}

/** why: the layout of RailOS's formatted timetable, with services in list order and a column for each run. */
export function timetableSpreadsheet(
	timetable: Timetable,
	lookup: CellLookup,
): string {
	const workings = workingsOf(timetable);
	return toCsv([
		[listHeading(timetable)],
		[],
		...timetable.services.flatMap((service) =>
			serviceRows(
				service,
				workings.filter((w) => w.service === service),
				lookup,
			),
		),
	]);
}
