/** why: shared builds without Node's types, and only the test runner reads this. */
declare const process: { env: Record<string, string | undefined> } | undefined;

export function envCount(name: string, fallback: number): number {
	const raw = typeof process === "undefined" ? undefined : process.env[name];
	const n = Number(raw);
	return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * why: a quick run in CI by default; `FC_NUM_RUNS` raises it for a soak run
 * locally or nightly, without editing the tests.
 */
export function numRuns(fallback = 60): number {
	return envCount("FC_NUM_RUNS", fallback);
}

/** why: the slowest CI job runs these under coverage, several times slower than a laptop, and a failing case then needs time to shrink. */
export function propertyTimeout(runs: number): number {
	return 60_000 + runs * 100;
}
