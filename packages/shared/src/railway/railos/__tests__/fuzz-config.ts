import type { Parameters } from "fast-check";

/** why: shared builds without Node types, so the environment is read through Reflect and narrowed instead of through `process.env`. */
function envVar(name: string): string | undefined {
	const proc: unknown = Reflect.get(globalThis, "process");
	if (typeof proc !== "object" || proc === null) return undefined;
	const env: unknown = Reflect.get(proc, "env");
	if (typeof env !== "object" || env === null) return undefined;
	const value: unknown = Reflect.get(env, name);
	return typeof value === "string" && value !== "" ? value : undefined;
}

const DEFAULT_RUNS = 1000;

/** why: CI runs a fixed number of cases; FC_RUNS lengthens a local session and FC_SEED replays a failure that CI printed. */
export function fuzzParams<T>(runsScale = 1): Parameters<T> {
	const runs = Number(envVar("FC_RUNS") ?? DEFAULT_RUNS);
	const seed = Number(envVar("FC_SEED"));
	return {
		numRuns: Math.max(1, Math.round(runs * runsScale)),
		...(Number.isInteger(seed) ? { seed } : {}),
	};
}

/** why: generous enough for a loaded CI machine, small enough that a quadratic blow-up or a runaway count fails. */
export const CONVERT_BUDGET_MS = 250;
