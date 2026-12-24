import {
	linkOffset,
	SignalAspect,
	type TrainView,
	type ViewSeg,
} from "@rail-op-sim/shared";
import { CELL_SIZE, gridToWorld } from "#/lib/grid";
import { showsFailure } from "#/lib/operateText";

/**
 * why: pure, with no pixi, so the geometry can be tested on its own. A segment
 * runs from the middle of its entry edge through the cell centre to the middle
 * of its exit edge, and a fraction is measured the same way.
 */

export interface Point {
	x: number;
	y: number;
}

export function edgePoint(gx: number, gy: number, link: number): Point {
	const centre = gridToWorld(gx, gy);
	const [dx, dy] = linkOffset(link);
	// why: grid +Y is up and world +Y is down.
	return {
		x: centre.x + (dx * CELL_SIZE) / 2,
		y: centre.y - (dy * CELL_SIZE) / 2,
	};
}

const lerp = (a: Point, b: Point, t: number): Point => ({
	x: a.x + (b.x - a.x) * t,
	y: a.y + (b.y - a.y) * t,
});

const dist = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);

const samePoint = (a: Point, b: Point): boolean => dist(a, b) < 1e-6;

/** why: eight samples is enough for a tight curve to read as a smooth band. */
const CURVE_STEPS = 8;

const LINK_UP = 1;
const LINK_LEFT = 3;
const LINK_RIGHT = 5;
const LINK_DOWN = 7;

const isVerticalLink = (link: number): boolean =>
	link === LINK_UP || link === LINK_DOWN;

const isCardinalLink = (link: number): boolean =>
	isVerticalLink(link) || link === LINK_LEFT || link === LINK_RIGHT;

const isQuarterTurn = (entry: number, exit: number): boolean =>
	isCardinalLink(entry) &&
	isCardinalLink(exit) &&
	isVerticalLink(entry) !== isVerticalLink(exit);

/**
 * why: a quarter turn cuts the corner, with the cell centre as the curve's
 * control point; other rails pass through the middle.
 */
export function segPath(seg: ViewSeg): Point[] {
	const entry = edgePoint(seg.gx, seg.gy, seg.entry);
	const centre = gridToWorld(seg.gx, seg.gy);
	const exit = edgePoint(seg.gx, seg.gy, seg.exit);
	if (!isQuarterTurn(seg.entry, seg.exit)) return [entry, centre, exit];
	const points: Point[] = [];
	for (let i = 0; i <= CURVE_STEPS; i++) {
		const t = i / CURVE_STEPS;
		points.push(lerp(lerp(entry, centre, t), lerp(centre, exit, t), t));
	}
	return points;
}

interface Station {
	point: Point;
	at: number;
}

function measure(points: readonly Point[]): Station[] {
	let at = 0;
	let prev: Point | undefined;
	return points.map((point) => {
		if (prev) at += dist(prev, point);
		prev = point;
		return { point, at };
	});
}

const lengthOf = (stations: readonly Station[]): number =>
	stations.at(-1)?.at ?? 0;

function atDistance(stations: readonly Station[], d: number): Point {
	const [first, ...rest] = stations;
	if (!first) throw new Error("an empty polyline has no points");
	const last = rest.at(-1);
	let prev = first;
	for (const s of rest) {
		if (d <= s.at || s === last) {
			const span = s.at - prev.at;
			const t = span > 0 ? (d - prev.at) / span : 0;
			return lerp(prev.point, s.point, Math.min(1, Math.max(0, t)));
		}
		prev = s;
	}
	return first.point;
}

function innerPoints(
	stations: readonly Station[],
	start: number,
	end: number,
): Point[] {
	return stations
		.slice(1, -1)
		.filter((s) => s.at > start + 1e-6 && s.at < end - 1e-6)
		.map((s) => s.point);
}

/** why: t is a fraction of the rail length, 0 at the entry edge and 1 at the exit. */
export function pointAlong(seg: ViewSeg, t: number): Point {
	const stations = measure(segPath(seg));
	return atDistance(stations, t * lengthOf(stations));
}

export function spanPoints(seg: ViewSeg): Point[] {
	const stations = measure(segPath(seg));
	const total = lengthOf(stations);
	const start = seg.from * total;
	const end = seg.to * total;
	return [
		atDistance(stations, start),
		...innerPoints(stations, start, end),
		atDistance(stations, end),
	];
}

export function pathTail(points: Point[], d: number): Point[] {
	const stations = measure(points);
	const total = lengthOf(stations);
	const end = points.at(-1);
	if (!end || points.length < 2 || d >= total) return points;
	const start = total - d;
	return [
		atDistance(stations, start),
		...innerPoints(stations, start, Number.POSITIVE_INFINITY),
		end,
	];
}

function longestPiece(paths: readonly Point[][]): Station[] {
	let best: Station[] = [];
	for (const points of paths) {
		if (points.length < 2) continue;
		const stations = measure(points);
		if (best.length === 0 || lengthOf(stations) > lengthOf(best)) {
			best = stations;
		}
	}
	return best;
}

/** why: the longest piece only, as the headcode uses, since a train mid-hop has its other piece elsewhere on the map. */
export function topLeft(paths: readonly Point[][]): Point | null {
	const points = longestPiece(paths).map((s) => s.point);
	if (points.length === 0) return null;
	return {
		x: Math.min(...points.map((p) => p.x)),
		y: Math.min(...points.map((p) => p.y)),
	};
}

export function labelAnchor(
	paths: readonly Point[][],
): { x: number; y: number; angle: number } | null {
	const best = longestPiece(paths);
	const [first, ...rest] = best;
	if (!first) return null;
	const mid = lengthOf(best) / 2;
	const last = rest.at(-1);
	let a = first;
	let b = first;
	for (const s of rest) {
		b = s;
		if (s.at >= mid || s === last) break;
		a = s;
	}
	let angle = Math.atan2(b.point.y - a.point.y, b.point.x - a.point.x);
	// why: keep the headcode in the right-side-up half-turn.
	if (angle > Math.PI / 2) angle -= Math.PI;
	else if (angle <= -Math.PI / 2) angle += Math.PI;
	const at = atDistance(best, mid);
	return { x: at.x, y: at.y, angle };
}

export function trainPaths(train: TrainView): Point[][] {
	return joinedPaths(train.segs);
}

/**
 * why: segments that meet are one stroke so caps do not overlap, and a
 * linked-track hop starts a new piece so nothing is drawn across the map.
 */
export function joinedPaths(segs: readonly ViewSeg[]): Point[][] {
	const paths: Point[][] = [];
	let current: Point[] = [];
	for (const seg of segs) {
		const span = spanPoints(seg);
		const last = current.at(-1);
		const [head] = span;
		if (last && head && !samePoint(last, head)) {
			paths.push(current);
			current = [];
		}
		for (const p of span) {
			const prev = current[current.length - 1];
			if (!prev || !samePoint(prev, p)) current.push(p);
		}
	}
	if (current.length > 0) paths.push(current);
	return paths;
}

export type Lamp = "red" | "yellow" | "doubleYellow" | "green" | "white";

const LAMP_RED = 0;
const LAMP_YELLOW = 1;
const LAMP_DOUBLE_YELLOW = 2;

/**
 * why: a two-aspect signal jumps to green, a three-aspect one has no double
 * yellow, and a shunt shows white for proceed.
 */
export function signalLamp(aspect: number, capability: number): Lamp {
	if (aspect <= LAMP_RED) return "red";
	if (capability === SignalAspect.SHUNT) return "white";
	if (capability === SignalAspect.TWO_ASPECT) return "green";
	if (aspect === LAMP_YELLOW) return "yellow";
	if (aspect === LAMP_DOUBLE_YELLOW && capability >= SignalAspect.FOUR_ASPECT)
		return "doubleYellow";
	return "green";
}

/** why: these match RailOS headcode backgrounds. */
const STATUS_COLORS: Record<Exclude<TrainView["status"], "waiting">, number> = {
	running: 0xcbd5e1,
	dwelling: 0x86efac,
	spad: 0xfde047,
	crashed: 0xdc2626,
	derailed: 0xdc2626,
	finished: 0x94a3b8,
};

const WAIT_COLORS: Record<NonNullable<TrainView["wait"]>, number> = {
	signal: 0x66ff00,
	train: 0x9999ff,
	buffers: 0x67e8f9,
	station: 0x86efac,
	signaller: 0xfbbf24,
	power: 0xfb923c,
};

const CALL_ON_COLOR = 0xff33ff;
const FAILED_COLOR = 0xff6600;

export function trainColor(train: TrainView): number {
	if (train.callingOnAllowed) return CALL_ON_COLOR;
	if (showsFailure(train)) return FAILED_COLOR;
	return train.status === "waiting"
		? WAIT_COLORS[train.wait ?? "station"]
		: STATUS_COLORS[train.status];
}
