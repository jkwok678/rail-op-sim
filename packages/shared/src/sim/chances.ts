/** why: the real chances are far too small for a test to meet, so a test can raise them. */
export interface Chances {
	/** why: RailOS rolls ten times a second, so an hour between failures is 1 in this many. */
	trainFailureStepsPerHour: number;
}

export const RAILOS_CHANCES: Chances = {
	trainFailureStepsPerHour: 36_000,
};
