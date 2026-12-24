/** why: the four 32-bit words of an `sfc32` generator, kept in the state so a saved session carries on with the same numbers. */
export type RandomState = [number, number, number, number];

const WARM_UP = 12;

function nextWord(state: RandomState): number {
	const [a, b, c, counter] = state;
	const word = (a + b + counter) >>> 0;
	state[0] = (b ^ (b >>> 9)) >>> 0;
	state[1] = (c + (c << 3)) >>> 0;
	state[2] = (((c << 21) | (c >>> 11)) + word) >>> 0;
	state[3] = (counter + 1) >>> 0;
	return word;
}

/** why: the first few numbers after a seed still look like the seed, so they are thrown away. */
export function seedRandom(seed: number): RandomState {
	const state: RandomState = [0x9e3779b9, 0x243f6a88, seed >>> 0, 1];
	for (let i = 0; i < WARM_UP; i++) nextWord(state);
	return state;
}

/**
 * why: a whole number from 0 to `n - 1`, as RailOS `random(n)` gives. It is
 * built from 53 bits, as the rarest chance here is 1 in 360 million, and 32
 * bits would make that wrong by several percent.
 */
export function randomBelow(state: RandomState, n: number): number {
	const high = nextWord(state) >>> 5;
	const low = nextWord(state) >>> 6;
	return Math.floor(((high * 2 ** 26 + low) / 2 ** 53) * n);
}
