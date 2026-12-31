/** why: the track's place in a signal's cell decides the flip, so the two diagonals need one each. */
type TrackLie = "level" | "upright" | "leftUpDiagonal" | "rightUpDiagonal";

const CELL = 16;

const LIE_BY_DIRECTION: Readonly<Record<string, TrackLie>> = {
	Left: "level",
	Right: "level",
	Up: "upright",
	Down: "upright",
	LeftUp: "leftUpDiagonal",
	RightDown: "leftUpDiagonal",
	RightUp: "rightUpDiagonal",
	LeftDown: "rightUpDiagonal",
};

const SIGNAL_FILE = /^(?:signal|shunt)((?:Left|Right)?(?:Up|Down)|Left|Right)/;

/** why: null for any other art, which has no side. The aspect icons show a signal head and a number, but no track. */
export function signalTrackLie(filename: string): TrackLie | null {
	const direction = SIGNAL_FILE.exec(filename)?.[1];
	return direction ? (LIE_BY_DIRECTION[direction] ?? null) : null;
}

type Box = [x: number, y: number, width: number, height: number];

const FLIPS: Readonly<Record<TrackLie, (...box: Box) => Box>> = {
	level: (x, y, w, h) => [x, CELL - y - h, w, h],
	upright: (x, y, w, h) => [CELL - x - w, y, w, h],
	leftUpDiagonal: (x, y, w, h) => [y, x, h, w],
	rightUpDiagonal: (x, y, w, h) => [CELL - y - h, CELL - x - w, h, w],
};

const BOX = /x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/g;

/**
 * why: mirrors the cell in its track's own line, as RailOS does, so the track
 * lands on itself. The numbers are rewritten because the canvas reads only
 * each `<rect>` and would miss a transform around them.
 */
export function flipSignal(svg: string, lie: TrackLie): string {
	return svg.replace(BOX, (_, ...groups: string[]) => {
		const [x = 0, y = 0, w = 0, h = 0] = groups.slice(0, 4).map(Number);
		const [fx, fy, fw, fh] = FLIPS[lie](x, y, w, h);
		return `x="${fx}" y="${fy}" width="${fw}" height="${fh}"`;
	});
}

/** why: any art but a signal's has no side, and stays as it is. */
export function signalOnSide(
	svg: string,
	filename: string,
	signalsOnRight: boolean,
): string {
	const lie = signalsOnRight ? signalTrackLie(filename) : null;
	return lie ? flipSignal(svg, lie) : svg;
}
