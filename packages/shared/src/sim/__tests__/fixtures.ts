import { defined } from "../../railway/__tests__/test-helpers";
import { Text } from "../../railway/element";
import { Map_ } from "../../railway/map/map";
import { setPreferredDirectionsAlongPath } from "../../railway/map/map-connectivity";
import { parseSimTime } from "../../railway/timetable/time";
import type {
	Action,
	Service,
	Timetable,
	TrainSpec,
} from "../../railway/timetable/types";
import {
	SignalAspect,
	type SignalAspectValue,
} from "../../railway/track/signal-aspects";
import type { TrackKind } from "../../railway/track/track-data";
import { createTrackData } from "../../railway/track/track-factory";
import { isOneOf } from "../../util/is-one-of";
import { applyPatch, type Patch } from "../../util/patch";
import { createEngine, type Engine } from "../engine";
import { nodeOf } from "../graph";
import { lockRequired } from "../routeLock";
import { releaseUnder } from "../routes";
import { startPosition, trainFromSpec } from "../trains";
import type { Route, Train } from "../types";
import { checkEveryCall } from "./invariants";

/**
 * Fixture railways for the engine tests, built on a default-scale map (cell ×
 * 16) so a forgotten cell/coordinate conversion fails loudly.
 */

export const CELL = 16;

export const TRAIN: TrainSpec = {
	startSpeedKmh: 0,
	maxSpeedKmh: 120,
	massTonnes: 200,
	brakeForceTonnes: 100,
	powerKw: 2000,
};

export const t = parseSimTime;

export function place(
	map: Map_,
	gx: number,
	gy: number,
	kind: TrackKind,
	subtype: string,
	platform = false,
	levelCrossing = false,
	aspect: SignalAspectValue = SignalAspect.FOUR_ASPECT,
): void {
	map.addTrack(
		createTrackData(kind, subtype, {
			platform1: platform,
			levelCrossing,
			aspect,
		}),
		gx * CELL,
		gy * CELL,
	);
}

/**
 * Tokens for {@link line}, one per cell left to right along `gy = 0`:
 *
 * - `X` an exit (its open side faces the rest of the line)
 * - `-` plain straight, `P` a straight platform, `L` a level crossing
 * - `>` / `<` a signal for traffic running right / left
 * - `s` a ground signal for traffic running right
 * - `]` / `[` buffer stops at the right / left end
 */
const LINE_TOKENS = ["X", "-", "P", "L", ">", "<", "s", "]", "["] as const;
export type Token = (typeof LINE_TOKENS)[number];

function lineToken(token: string): Token {
	if (!isOneOf(LINE_TOKENS, token)) {
		throw new Error(`line fixture has no track for ${token}`);
	}
	return token;
}

/**
 * A straight railway from tokens, with preferred directions set both ways
 * end to end — or, `oneWay`, left to right only. Cells start at `gx = 0`.
 */
export function line(
	tokens: string,
	names: Record<number, string> = {},
	{ oneWay = false }: { oneWay?: boolean } = {},
): Map_ {
	const map = new Map_();
	const last = tokens.length - 1;
	[...tokens].forEach((token, gx) => {
		placeToken(map, gx, lineToken(token), gx === 0, gx === last);
	});
	for (const [gx, name] of Object.entries(names))
		nameCells(map, [Number(gx)], name);
	map.makeTrackList();
	const left = map.getTrackAt(0, 0);
	const right = map.getTrackAt(last * CELL, 0);
	if (!left || !right) throw new Error("line fixture has no ends");
	setPreferredDirectionsAlongPath(map, left, right);
	if (!oneWay) setPreferredDirectionsAlongPath(map, right, left);
	return map;
}

/**
 * Two one-way lines joined by a pair of linked tracks, run left to right:
 *
 * ```
 *  row 0:  X(0) -(1) >(2) -(3) LR(4)          ← mouth on the right
 *  row 3:  LL(0) -(1) >(2) -(3) X(4)          ← mouth on the left
 * ```
 *
 * `paired: false` leaves the portals unconnected.
 */
export function linkedLine({ paired = true } = {}): Map_ {
	const map = new Map_();
	place(map, 0, 0, "exit", "EXITLEFT");
	place(map, 1, 0, "straight", "STRAIGHTH");
	place(map, 2, 0, "signal", "SIGNALRIGHT");
	place(map, 3, 0, "straight", "STRAIGHTH");
	place(map, 4, 0, "linked", "LINKRIGHT");
	place(map, 0, 3, "linked", "LINKLEFT");
	place(map, 1, 3, "straight", "STRAIGHTH");
	place(map, 2, 3, "signal", "SIGNALRIGHT");
	place(map, 3, 3, "straight", "STRAIGHTH");
	place(map, 4, 3, "exit", "EXITRIGHT");
	map.makeTrackList();
	const at = (gx: number, gy: number) => {
		const track = map.getTrackAt(gx * CELL, gy * CELL);
		if (!track) throw new Error(`no track at (${gx}, ${gy})`);
		return track;
	};
	if (paired) {
		map.connectTwoLinkedTracks(4 * CELL, 0);
		map.connectTwoLinkedTracks(0, 3 * CELL);
		setPreferredDirectionsAlongPath(map, at(0, 0), at(4, 3));
	} else {
		setPreferredDirectionsAlongPath(map, at(0, 0), at(4, 0));
		setPreferredDirectionsAlongPath(map, at(0, 3), at(4, 3));
	}
	return map;
}

function placeToken(
	map: Map_,
	gx: number,
	token: Token,
	first: boolean,
	last: boolean,
): void {
	switch (token) {
		case "X":
			// EXITLEFT's open link is on the right, so it sits at the left end.
			place(map, gx, 0, "exit", first ? "EXITLEFT" : "EXITRIGHT");
			return;
		case "-":
			place(map, gx, 0, "straight", "STRAIGHTH");
			return;
		case "P":
			place(map, gx, 0, "straight", "STRAIGHTH", true);
			return;
		case "L":
			place(map, gx, 0, "straight", "STRAIGHTH", false, true);
			return;
		case ">":
			place(map, gx, 0, "signal", "SIGNALRIGHT");
			return;
		case "<":
			place(map, gx, 0, "signal", "SIGNALLEFT");
			return;
		case "s":
			place(
				map,
				gx,
				0,
				"signal",
				"SIGNALRIGHT",
				false,
				false,
				SignalAspect.SHUNT,
			);
			return;
		case "]":
			if (!last) throw new Error("buffers must end the line");
			place(map, gx, 0, "buffer", "BUFFERRIGHT");
			return;
		case "[":
			if (!first) throw new Error("buffers must start the line");
			place(map, gx, 0, "buffer", "BUFFERLEFT");
			return;
	}
}

/** One shared label across `gxs` on row 0, the way the editor names a station. */
export function nameCells(
	map: Map_,
	gxs: number[],
	name: string,
	gy = 0,
): void {
	const text = new Text(defined(gxs[0], "gxs[0]") * CELL, gy * CELL, name, {
		family: "sans-serif",
		pointSize: 12,
	});
	map.addText(text);
	for (const gx of gxs) {
		const track = map.getTrackAt(gx * CELL, gy * CELL);
		if (!track) throw new Error(`no track at (${gx}, ${gy})`);
		track.setText(text);
	}
}

/**
 * A passing loop between two exits, preferred both ways:
 *
 * ```
 *  row 1:            (2,1)╱‾‾(3,1)╲
 *  row 0:  X(0) -(1) SW(2)  -(3) -(4)  SW(5) -(6) X(7)
 * ```
 *
 * Cells 2 and 5 are switches; the loop runs through (3,1) and (4,1).
 */
export function passingLoop(): Map_ {
	const map = new Map_();
	place(map, 0, 0, "exit", "EXITLEFT");
	place(map, 1, 0, "straight", "STRAIGHTH");
	place(map, 2, 0, "switch", "SWITCH1"); // stem 3, through 5, diverge 2 (up-right)
	place(map, 3, 0, "straight", "STRAIGHTH");
	place(map, 4, 0, "straight", "STRAIGHTH");
	place(map, 5, 0, "switch", "SWITCH2"); // stem 5, through 3, diverge 0 (up-left)
	place(map, 6, 0, "straight", "STRAIGHTH");
	place(map, 7, 0, "exit", "EXITRIGHT");
	place(map, 3, 1, "curved", "CURVE1"); // 6 ↔ 5
	place(map, 4, 1, "curved", "CURVE2"); // 3 ↔ 8
	map.makeTrackList();
	const at = (gx: number, gy: number) => {
		const track = map.getTrackAt(gx * CELL, gy * CELL);
		if (!track) throw new Error(`no track at (${gx}, ${gy})`);
		return track;
	};
	for (const [a, b] of [
		[at(0, 0), at(7, 0)],
		[at(7, 0), at(0, 0)],
	] as const) {
		setPreferredDirectionsAlongPath(map, a, b);
	}
	// The loop, both ways, through the diverging legs.
	for (const [entry, exit, cell] of [
		[3, 2, at(2, 0)],
		[2, 3, at(2, 0)],
		[6, 5, at(3, 1)],
		[5, 6, at(3, 1)],
		[3, 8, at(4, 1)],
		[8, 3, at(4, 1)],
		[0, 5, at(5, 0)],
		[5, 0, at(5, 0)],
	] as const) {
		cell.addPreferredDirection(entry, exit);
	}
	return map;
}

/**
 * A passing loop with a signal on each leg after the facing points, traffic
 * running right:
 *
 * ```
 *  row 1:            (2,1)╱‾(3,1)>‾(4,1)╲
 *  row 0:  X(0) >(1) SW(2) >(3) -(4) -(5) SW(6) -(7) X(8)
 * ```
 *
 * Main signal at (3,0), loop signal at (4,1). `loopPreferred: false` leaves
 * the loop without preferred directions.
 */
export function signalledLoop({ loopPreferred = true } = {}): Map_ {
	const map = new Map_();
	place(map, 0, 0, "exit", "EXITLEFT");
	place(map, 1, 0, "signal", "SIGNALRIGHT");
	place(map, 2, 0, "switch", "SWITCH1");
	place(map, 3, 0, "signal", "SIGNALRIGHT");
	place(map, 4, 0, "straight", "STRAIGHTH");
	place(map, 5, 0, "straight", "STRAIGHTH");
	place(map, 6, 0, "switch", "SWITCH2");
	place(map, 7, 0, "straight", "STRAIGHTH");
	place(map, 8, 0, "exit", "EXITRIGHT");
	place(map, 3, 1, "curved", "CURVE1");
	place(map, 4, 1, "signal", "SIGNALRIGHT");
	place(map, 5, 1, "curved", "CURVE2");
	map.makeTrackList();
	const at = (gx: number, gy: number) => {
		const track = map.getTrackAt(gx * CELL, gy * CELL);
		if (!track) throw new Error(`no track at (${gx}, ${gy})`);
		return track;
	};
	// Set by hand, main line both ways and the loop (below) one way only.
	for (let gx = 0; gx <= 8; gx++) {
		at(gx, 0).addPreferredDirection(3, 5);
		at(gx, 0).addPreferredDirection(5, 3);
	}
	if (loopPreferred) {
		for (const [entry, exit, track] of [
			[3, 2, at(2, 0)],
			[6, 5, at(3, 1)],
			[3, 5, at(4, 1)],
			[3, 8, at(5, 1)],
			[0, 5, at(6, 0)],
		] as const) {
			track.addPreferredDirection(entry, exit);
		}
	}
	return map;
}

/**
 * Two lines running right, joined by a crossover from the lower to the upper:
 *
 * ```
 *  row 1:  X(0) >(1) -(2) SW(3) -(4) X(5)
 *                       ╱
 *  row 0:  X(0) >(1) SW(2) -(3) -(4) X(5)
 * ```
 */
export function crossoverPoints(): Map_ {
	const map = new Map_();
	for (const gy of [0, 1]) {
		place(map, 0, gy, "exit", "EXITLEFT");
		place(map, 1, gy, "signal", "SIGNALRIGHT");
		place(map, 4, gy, "straight", "STRAIGHTH");
		place(map, 5, gy, "exit", "EXITRIGHT");
	}
	place(map, 2, 0, "switch", "SWITCH1"); // stem 3, through 5, diverge 2 (up-right)
	place(map, 3, 0, "straight", "STRAIGHTH");
	place(map, 2, 1, "straight", "STRAIGHTH");
	place(map, 3, 1, "switch", "SWITCH4"); // stem 5, through 3, diverge 6 (down-left)
	map.makeTrackList();
	const at = (gx: number, gy: number) =>
		defined(map.getTrackAt(gx * CELL, gy * CELL), `track at (${gx}, ${gy})`);
	setPreferredDirectionsAlongPath(map, at(0, 0), at(5, 0));
	setPreferredDirectionsAlongPath(map, at(0, 1), at(5, 1));
	at(2, 0).addPreferredDirection(3, 2);
	at(3, 1).addPreferredDirection(6, 5);
	return map;
}

/**
 * A one-way line running right crossed by a one-way line running down, on a
 * level crossover or, `flyover`, a grade-separated flyover:
 *
 * ```
 *  col 4:                 X(4,0) ▼(4,1)
 *  row 2:  X(0) -(1) >(2) -(3) +(4) -(5) X(6)
 *  col 4:                 -(4,3) X(4,4)
 * ```
 */
export function crossingLines({ flyover = false } = {}): Map_ {
	const map = new Map_();
	place(map, 0, 2, "exit", "EXITLEFT");
	place(map, 1, 2, "straight", "STRAIGHTH");
	place(map, 2, 2, "signal", "SIGNALRIGHT");
	place(map, 3, 2, "straight", "STRAIGHTH");
	if (flyover) place(map, 4, 2, "flyover", "FLYOVER1");
	else place(map, 4, 2, "crossover", "CROSSOVER1");
	place(map, 5, 2, "straight", "STRAIGHTH");
	place(map, 6, 2, "exit", "EXITRIGHT");
	place(map, 4, 0, "exit", "EXITDOWN");
	place(map, 4, 1, "signal", "SIGNALUP");
	place(map, 4, 3, "straight", "STRAIGHTV");
	place(map, 4, 4, "exit", "EXITUP");
	map.makeTrackList();
	const at = (gx: number, gy: number) => {
		const track = map.getTrackAt(gx * CELL, gy * CELL);
		if (!track) throw new Error(`no track at (${gx}, ${gy})`);
		return track;
	};
	setPreferredDirectionsAlongPath(map, at(0, 2), at(6, 2));
	setPreferredDirectionsAlongPath(map, at(4, 0), at(4, 4));
	return map;
}

/**
 * Two one-way lines whose diagonals cross at the corner between four cells,
 * sharing none of them:
 *
 * ```
 *  row 1:  X(0) -(1) -(2) ╮(3) ╭(4) -(5) X(6)     ← exits right, and left
 *                            ╳
 *  row 0:  X(0) -(1) >(2) ╯(3) ╰(4) <(5) X(6)     ← signals each way in
 * ```
 *
 * The rising line runs (0,0) to (6,1); the falling one runs (6,0) to (0,1).
 * With `bay`, the rising one ends in a platform, (5,1) to (7,1), and buffers.
 */
export function crossedDiagonals({ bay = false } = {}): Map_ {
	const map = new Map_();
	place(map, 0, 0, "exit", "EXITLEFT");
	place(map, 1, 0, "straight", "STRAIGHTH");
	place(map, 2, 0, "signal", "SIGNALRIGHT");
	place(map, 3, 0, "curved", "CURVE4"); // 3 ↔ 2
	place(map, 4, 1, "curved", "CURVE1"); // 6 ↔ 5
	place(map, 5, 1, "straight", "STRAIGHTH", bay);
	if (bay) {
		place(map, 6, 1, "straight", "STRAIGHTH", true);
		place(map, 7, 1, "straight", "STRAIGHTH", true);
		place(map, 8, 1, "buffer", "BUFFERRIGHT");
	} else place(map, 6, 1, "exit", "EXITRIGHT");
	place(map, 6, 0, "exit", "EXITRIGHT");
	place(map, 5, 0, "signal", "SIGNALLEFT");
	place(map, 4, 0, "curved", "CURVE3"); // 5 ↔ 0
	place(map, 3, 1, "curved", "CURVE2"); // 8 ↔ 3
	place(map, 2, 1, "straight", "STRAIGHTH");
	place(map, 1, 1, "straight", "STRAIGHTH");
	place(map, 0, 1, "exit", "EXITLEFT");
	map.makeTrackList();
	const at = (gx: number, gy: number) => {
		const track = map.getTrackAt(gx * CELL, gy * CELL);
		if (!track) throw new Error(`no track at (${gx}, ${gy})`);
		return track;
	};
	setPreferredDirectionsAlongPath(map, at(0, 0), at(bay ? 8 : 6, 1));
	setPreferredDirectionsAlongPath(map, at(6, 0), at(0, 1));
	return map;
}

export function timetable(
	services: Service[],
	startTime = t("06:00"),
): Timetable {
	return { version: 1, startTime, services };
}

export function service(
	ref: string,
	actions: Action[],
	extra: Patch<Service> = {},
): Service {
	return applyPatch({ ref, train: { ...TRAIN }, actions }, extra);
}

export function engineFor(map: Map_, tt: Timetable = timetable([])): Engine {
	return checkEveryCall(createEngine({ map, timetable: tt }));
}

/** Run `engine` for `seconds` of timetable time. */
export function runFor(engine: Engine, seconds: number): void {
	engine.advance(seconds);
}

export const cell = (gx: number, gy = 0) => ({ gx, gy });

/** Put a train straight onto the railway, outside any timetable. */
export function addTrain(
	engine: Engine,
	rear: { gx: number; gy: number },
	front: { gx: number; gy: number },
	spec: Partial<TrainSpec> = {},
): Train {
	const position = startPosition(engine.graph, engine.state.lies, rear, front);
	if (!position) throw new Error("cannot place a train there");
	const train = trainFromSpec(
		engine.state.nextTrainId++,
		"1A01",
		"",
		{ ...TRAIN, ...spec },
		{
			ref: "1A01",
			repeat: 0,
			index: 0,
			at: null,
			arrivedAt: null,
			lastActionAt: 0,
			releaseAt: null,
			extraDwell: 0,
			heldReported: false,
			done: false,
		},
	);
	train.segs = position.segs;
	train.frontM = position.frontM;
	engine.state.trains.push(train);
	releaseUnder(engine.state, train);
	return train;
}

/** Whether cancelling all of `route` now would need a lock. */
export function needsLock({ graph, state }: Engine, route: Route): boolean {
	return lockRequired(graph, state, route, route.segs, 0);
}

/** The cell a train's front is in. */
export function frontCell(
	engine: Engine,
	train: Train,
): { gx: number; gy: number } {
	return nodeOf(engine.graph, defined(train.segs.at(-1), "train front").node)
		.cell;
}
