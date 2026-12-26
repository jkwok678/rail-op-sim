import { expect, it } from "vitest";
import {
	addTrain,
	cell,
	crossingLines,
	engineFor,
	service,
	t,
	timetable,
} from "./fixtures";

/** 1A01 starts on the line running down, with its front where the other line crosses. */
const startingOnCrossing = (flyover: boolean) =>
	engineFor(
		crossingLines({ flyover }),
		timetable([
			service("1A01", [
				{
					kind: "startNew",
					time: t("06:00"),
					rear: cell(4, 1),
					front: cell(4, 2),
				},
				{ kind: "finishExit", time: t("06:05"), exits: [cell(4, 4)] },
			]),
		]),
	);

const LEVELS = [
	{ where: "over a flyover", flyover: true, held: false },
	{ where: "on a level crossover", flyover: false, held: true },
] as const;

it.each(LEVELS)(
	"a start $where goes by the route on its own rail only",
	({ flyover, held }) => {
		const engine = startingOnCrossing(flyover);
		expect(
			engine.handle({
				type: "setRoute",
				via: [],
				from: cell(2, 2),
				to: cell(6, 2),
				kind: "preferred",
			}),
		).toEqual({ ok: true });
		engine.handle({ type: "run" });
		engine.advance(1);
		expect(engine.state.trains).toHaveLength(held ? 0 : 1);
		if (held) {
			expect(engine.drainLog().map((l) => l.text)).toContainEqual(
				expect.stringContaining("a route is set against its start"),
			);
		}
	},
);

it.each(LEVELS)(
	"a start $where goes by the train on its own rail only",
	({ flyover, held }) => {
		const engine = startingOnCrossing(flyover);
		const standing = addTrain(engine, cell(3, 2), cell(4, 2));
		standing.status = "dwelling";
		engine.handle({ type: "run" });
		engine.advance(1);
		expect(engine.state.trains).toHaveLength(held ? 1 : 2);
		if (held) {
			expect(engine.drainLog().map((l) => l.text)).toContainEqual(
				expect.stringContaining("its start position is occupied"),
			);
		}
	},
);
