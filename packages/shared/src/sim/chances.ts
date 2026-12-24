import type { DisruptionLevel } from "./disruptions";

type ByLevel = Record<Exclude<DisruptionLevel, "none">, number>;

/** why: each is "one in this many". RailOS's own are too rare for a test to meet, so an engine can be given others. */
export interface Chances {
	/** why: RailOS rolls ten times a second, so an hour between failures is 1 in this many. */
	trainFailureStepsPerHour: number;
	/** why: rolled each time a set of points is about to move. */
	points: ByLevel;
	/** why: rolled for each signal along a route as it is set, and as a train passes one. */
	signal: ByLevel;
	/** why: the mean days between restrictions on one piece of plain track, as RailOS counts them. */
	trackDays: ByLevel;
}

export const RAILOS_CHANCES: Chances = {
	trainFailureStepsPerHour: 36_000,
	points: { minor: 1000, moderate: 400, major: 200 },
	signal: { minor: 2000, moderate: 1000, major: 500 },
	trackDays: { minor: 200, moderate: 100, major: 50 },
};
