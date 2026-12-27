import { expect, it } from "vitest";
import railwayFile from "../../../../../test-data/Lea Valley.rly?raw";
import timetableFile from "../../../../../test-data/Lea Valley Lines 2022.ttb?raw";
import {
	convertRailosRailway,
	convertRailosTimetable,
} from "../../railway/railos";
import type { Timetable } from "../../railway/timetable/types";
import { envCount } from "../../testing";
import { type Chances, RAILOS_CHANCES } from "../chances";
import type { FailureKind } from "../disruptions";
import { createEngine, type Engine } from "../engine";
import { failureKind } from "../failures";
import { nodeOf } from "../graph";
import { Signaller } from "../signaller";
import { t } from "./fixtures";
import { checkInvariants } from "./invariants";

/**
 * why: short in CI, at the peak and with failures made common. The whole
 * session, whose last two hours are the peak, takes several minutes:
 * `SESSION_MINUTES=270 SESSION_SEED=2 pnpm --filter @rail-op-sim/shared exec vitest run disruptedSession`
 */
const SHORT_MINUTES = 20;
const MINUTES = envCount("SESSION_MINUTES", SHORT_MINUTES);
const SEED = envCount("SESSION_SEED", 1);
const TIMEOUT_MS = 120_000 + MINUTES * 10_000;

const PEAK = t("07:00");
const CHECK_EVERY_S = 20;
const HOURS_BETWEEN_TRAIN_FAILURES = 10;

/** why: RailOS's own chances would give a short session almost nothing. */
const OFTEN: Partial<Chances> = {
	trainFailureStepsPerHour: RAILOS_CHANCES.trainFailureStepsPerHour / 60,
	points: { minor: 8, moderate: 8, major: 8 },
	signal: { minor: 8, moderate: 8, major: 8 },
	trackDays: { minor: 2, moderate: 2, major: 2 },
};

/** why: the first trains are hours before the peak, and one that would already be out has nowhere to start from. */
function fromThePeak(timetable: Timetable): Timetable {
	return {
		...timetable,
		startTime: PEAK,
		services: timetable.services.filter(({ actions: [start] }) => {
			return start?.kind !== "startNew" || start.time >= PEAK;
		}),
	};
}

function busyRailway(): Engine {
	const { map } = convertRailosRailway(railwayFile);
	const { timetable } = convertRailosTimetable(timetableFile, {
		title: "Lea Valley",
	});
	return MINUTES === SHORT_MINUTES
		? createEngine({
				map,
				timetable: fromThePeak(timetable),
				seed: SEED,
				chances: OFTEN,
			})
		: createEngine({ map, timetable, seed: SEED });
}

it(
	"a busy railway with every disruption at major is played without an accident",
	() => {
		const engine = busyRailway();
		const { graph, state } = engine;
		const signaller = new Signaller(engine);
		for (const command of [
			{ type: "setDelayMode", mode: "major" },
			{ type: "setFailureMode", mode: "major" },
			{ type: "setTrainFailureRate", hours: HOURS_BETWEEN_TRAIN_FAILURES },
			{ type: "setAllAutoRoutes" },
			{ type: "run" },
		] as const) {
			expect(engine.handle(command).ok, command.type).toBe(true);
		}

		const failed = new Set<FailureKind | null>();
		const end = state.time + MINUTES * 60;
		for (let second = 1; state.time < end; second++) {
			signaller.work();
			engine.advance(1);
			for (const { node } of state.failures) {
				failed.add(failureKind(nodeOf(graph, node)));
			}
			if (second % CHECK_EVERY_S === 0) {
				const broken = checkInvariants(engine, null, { safe: true });
				expect(broken, `at ${state.time}`).toEqual([]);
			}
		}

		expect(failed.size).toBeGreaterThan(0);
		expect(state.counters.trainFailures).toBeGreaterThan(0);
		expect(signaller.tally.trainsRepaired).toBeGreaterThan(0);
		expect(state.counters.onTimeDeps).toBeGreaterThan(0);
	},
	TIMEOUT_MS,
);
