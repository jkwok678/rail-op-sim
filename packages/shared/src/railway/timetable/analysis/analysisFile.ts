import { toCsv } from "../../../util/csv";
import { formatSimTime } from "../time";
import type { ServiceRef, Timetable } from "../types";
import type { TimetableAnalysis } from "./analyse";
import type { ClashCheck } from "./clashes";
import type { OccupancyRow } from "./occupancy";

type RunName = (train: { ref: ServiceRef; run: number }) => string;

interface FileSection {
	about: string[];
	/** why: RailOS spreads its column titles over two rows. */
	columns: string[][];
	rows: string[][];
	/** why: ends "Nothing to report for ...". */
	subject: string;
}

const starred = (star: boolean, location: string): string =>
	star ? `* ${location}` : location;

function clashSection(
	{ withinMinutes, rows }: ClashCheck,
	runName: RunName,
	words: {
		title: string;
		subject: string;
		verb: string;
		time: string;
		code: string;
	},
): FileSection {
	const { title, subject, verb, time, code } = words;
	const minutes = `${withinMinutes} minute${withinMinutes === 1 ? "" : "s"}`;
	return {
		about: [
			`${title} & pass analysis: an asterisk means that the number of same ${code} code ${subject} and passes is equal to or greater than the number of platforms.`,
			`If the total number of ${subject} and passes at the same time exceeds the number of platforms the 'Trains present at location analysis' will show an asterisk.`,
		],
		columns: [
			[
				"Location",
				"Number of",
				"Number of",
				`Services ${verb} within ${minutes} with their ${time} times and ${code} codes`,
			],
			["", "Platforms", "Trains"],
		],
		rows: rows.map(({ location, platforms, trains, full }) => [
			starred(full, location),
			String(platforms ?? 0),
			String(trains.length),
			...trains.flatMap((train) => [
				runName(train),
				formatSimTime(train.time),
				train.letter,
			]),
		]),
		subject,
	};
}

function stretchText({ from, to, trains }: OccupancyRow): string {
	const time =
		from === to
			? formatSimTime(from)
			: `${formatSimTime(from)} to ${formatSimTime(to)}`;
	const staying = trains.filter((train) => train.remainsHere).length;
	if (staying === 0) return time;
	return `${time} (${staying} ${staying === 1 ? "remains" : "remain"} here)`;
}

const occupancySection = (
	rows: readonly OccupancyRow[],
	runName: RunName,
): FileSection => ({
	about: [
		"Trains present at location analysis: an asterisk means that the number of trains at the location is greater than the number of platforms.",
	],
	columns: [
		[
			"Location",
			"Number of",
			"Number of",
			"Time",
			"Services at the location at that time",
		],
		["", "Platforms", "Trains"],
	],
	rows: rows.map((row) => [
		starred(row.overfull, row.location),
		String(row.platforms ?? 0),
		String(row.trains.length),
		stretchText(row),
		...row.trains.map(runName),
	]),
	subject: "trains at locations",
});

/** why: in RailOS's order. */
const SECTIONS: ((
	analysis: TimetableAnalysis,
	runName: RunName,
) => FileSection)[] = [
	({ arrivals }, runName) =>
		clashSection(arrivals, runName, {
			title: "Arrival",
			subject: "arrivals",
			verb: "arriving",
			time: "arrival",
			code: "approach",
		}),
	({ departures }, runName) =>
		clashSection(departures, runName, {
			title: "Departure",
			subject: "departures",
			verb: "departing",
			time: "departure",
			code: "exit",
		}),
	({ occupancy }, runName) => occupancySection(occupancy, runName),
];

function sectionRows({
	about,
	columns,
	rows,
	subject,
}: FileSection): string[][] {
	return [
		...about.map((line) => [line]),
		[],
		...columns,
		[],
		...(rows.length > 0 ? rows : [[`Nothing to report for ${subject}`]]),
		[],
		[],
	];
}

/** why: the layout of RailOS's analysis file. Its railway title is left out, as our railways have none, and so is the pointer to its manual. */
export function timetableAnalysisFile(
	analysis: TimetableAnalysis,
	{ title, services }: Timetable,
): string {
	const repeating = new Set(
		services.flatMap(({ ref, repeat }) => (repeat?.count ? [ref] : [])),
	);
	const runName: RunName = ({ ref, run }) => {
		if (!repeating.has(ref)) return ref;
		return `${ref} (${run === 0 ? "First service" : `Repeat ${run}`})`;
	};
	return toCsv([
		[`Timetable analysis${title ? ` for timetable: '${title}'` : ""}`],
		[],
		[],
		...SECTIONS.flatMap((section) => sectionRows(section(analysis, runName))),
	]);
}
