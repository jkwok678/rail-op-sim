import {
	type Cell,
	ExitType,
	type Map as Map_,
	SignalType,
	type Track,
} from "@rail-op-sim/shared";

/**
 * why: the editor calls a railway complete even when its signals face the wrong
 * way, and trains then run straight past them. The tutorial needs to know that
 * the line can really be worked, wherever on the map it was built.
 */

/** why: link numbers, which run left to right and top to bottom from 0. */
const WEST = 3;
const EAST = 5;

/** why: a train takes up two squares, so it needs two platforms to stand at. */
export const STATION_SQUARES = 2;

export type FaultKind =
	| "unjoined"
	| "wrongWaySignal"
	| "extraSignal"
	| "shortStation"
	| "earlyExit"
	| "otherPiece";

/** why: read west to east, and only as far as the first thing wrong with it. */
export interface PracticeLine {
	pieces: Track[];
	signals: Track[];
	/** why: the straights between the two signals. */
	station: Track[];
	eastExit: Track | null;
	fault: FaultKind | null;
}

export const EMPTY_LINE: PracticeLine = {
	pieces: [],
	signals: [],
	station: [],
	eastExit: null,
	fault: null,
};

function faultOf(line: PracticeLine, next: Track): FaultKind | null {
	const { signals, station } = line;
	switch (next.data.kind) {
		case "straight":
			return null;
		case "signal":
			if (next.data.subtype !== SignalType.SIGNALRIGHT) return "wrongWaySignal";
			if (signals.length === 2) return "extraSignal";
			return signals.length === 1 && station.length < STATION_SQUARES
				? "shortStation"
				: null;
		case "exit":
			return signals.length < 2 ? "earlyExit" : null;
		default:
			return "otherPiece";
	}
}

function addPiece(line: PracticeLine, next: Track): void {
	line.pieces.push(next);
	if (next.data.kind === "signal") line.signals.push(next);
	else if (next.data.kind === "exit") line.eastExit = next;
	else if (line.signals.length === 1) line.station.push(next);
}

function readFrom(map: Map_, westExit: Track): PracticeLine {
	const line: PracticeLine = {
		pieces: [westExit],
		signals: [],
		station: [],
		eastExit: null,
		fault: null,
	};
	let last = westExit;
	while (!line.eastExit) {
		const next = map.getTrackAt(last.getLocationX() + 1, last.getLocationY());
		if (!next) break;
		line.fault =
			last.getLinkAt(EAST) && next.getLinkAt(WEST)
				? faultOf(line, next)
				: "unjoined";
		if (line.fault) break;
		addPiece(line, next);
		last = next;
	}
	return line;
}

/** why: a stray exit somewhere else must not hide the line the user is building. */
export function readPracticeLine(map: Map_): PracticeLine {
	let longest = EMPTY_LINE;
	map.forEachTrack((track) => {
		if (track.data.subtype !== ExitType.EXITLEFT) return;
		const line = readFrom(map, track);
		if (line.pieces.length > longest.pieces.length) longest = line;
	});
	return longest;
}

/** why: only squares next to each other make one station. */
export function platformsOf({ station }: PracticeLine): Track[] {
	const first = station.findIndex((track) => track.hasPlatform());
	if (first === -1) return [];
	const rest = station.slice(first);
	const end = rest.findIndex((track) => !track.hasPlatform());
	return end === -1 ? rest : rest.slice(0, end);
}

export function runsEast({ pieces }: PracticeLine): boolean {
	return pieces.every((track) =>
		track.getPreferredDirections().some(({ exit }) => exit === EAST),
	);
}

/** why: a timetable books the name, so every platform in the station must answer to one. */
export function stationName(line: PracticeLine): string | null {
	const names = new Set(
		platformsOf(line).map(
			(track) => track.getText()?.getReadableText().trim() ?? "",
		),
	);
	const [name] = names;
	return names.size === 1 && name ? name : null;
}

const cellOf = (track: Track): Cell => ({
	gx: track.getLocationX(),
	gy: track.getLocationY(),
});

/** why: the fixed landmarks the timetable tutorial checks, regardless of where on the grid the line was built. */
export interface PracticeRailway {
	westExit: Cell;
	nextCell: Cell;
	signal1: Cell;
	signal2: Cell;
	eastExit: Cell;
	station: string;
}

export function practiceRailway(line: PracticeLine): PracticeRailway | null {
	const west = line.pieces[0];
	const next = line.pieces[1];
	const [signal1, signal2] = line.signals;
	const station = stationName(line);
	if (!west || !next || !signal1 || !signal2 || !line.eastExit || !station) {
		return null;
	}
	return {
		westExit: cellOf(west),
		nextCell: cellOf(next),
		signal1: cellOf(signal1),
		signal2: cellOf(signal2),
		eastExit: cellOf(line.eastExit),
		station,
	};
}
