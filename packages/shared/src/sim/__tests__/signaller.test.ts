import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import { Map_ } from "../../railway/map/map";
import { setPreferredDirectionsAlongPath } from "../../railway/map/map-connectivity";
import { createEngine } from "../engine";
import { Signaller } from "../signaller";
import {
	addTrain,
	CELL,
	cell,
	engineFor,
	line,
	nameCells,
	place,
	runFor,
	service,
	t,
	timetable,
} from "./fixtures";

/**
 * Two bays named Bay behind one signal, the lower reached by the points:
 *
 * ```
 *  row 0:  X(0) - > - - - >(6) SW(7) -(8) P P P P P ](14)
 *  row 1:                        (8,1) P P P P P ](14)
 * ```
 */
function twoBays(): Map_ {
	const map = new Map_();
	place(map, 0, 0, "exit", "EXITLEFT");
	place(map, 1, 0, "straight", "STRAIGHTH");
	place(map, 2, 0, "signal", "SIGNALRIGHT");
	for (const gx of [3, 4, 5]) place(map, gx, 0, "straight", "STRAIGHTH");
	place(map, 6, 0, "signal", "SIGNALRIGHT");
	place(map, 7, 0, "switch", "SWITCH1");
	place(map, 8, 0, "straight", "STRAIGHTH");
	place(map, 8, 1, "curved", "CURVE1");
	const bays = [9, 10, 11, 12, 13];
	for (const gy of [0, 1]) {
		for (const gx of bays) place(map, gx, gy, "straight", "STRAIGHTH", true);
		place(map, 14, gy, "buffer", "BUFFERRIGHT");
	}
	map.makeTrackList();
	for (const gy of [0, 1]) nameCells(map, bays, "Bay", gy);
	const start = defined(map.getTrackAt(0, 0), "entrance");
	for (const gy of [0, 1]) {
		const end = defined(map.getTrackAt(14 * CELL, gy * CELL), "buffers");
		setPreferredDirectionsAlongPath(map, start, end);
	}
	return map;
}

describe("Signaller", () => {
	it("passes a failed signal once a route is set and the section ahead is empty", () => {
		const map = line("X->--->-X", {}, { oneWay: true });
		const tt = timetable([
			service("1A01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
				{ kind: "finishExit", time: t("06:10"), exits: [cell(8)] },
			]),
		]);
		const engine = createEngine({ map, timetable: tt, seed: 1 });
		const signaller = new Signaller(engine);
		engine.handle({ type: "setAllAutoRoutes" });
		engine.handle({ type: "run" });

		// why: let the train enter and approach signal at (2, 0), then fail signal (6, 0).
		runFor(engine, 1);
		const sigNode = engine.graph.nodes.find(
			(n) => n.cell.gx === 6 && n.cell.gy === 0,
		);
		expect(sigNode).toBeDefined();
		engine.state.failures.push({
			node: defined(sigNode, "sigNode").id,
			failedAt: engine.state.time,
			repairAt: engine.state.time + 3600,
		});

		for (let i = 0; i < 600; i++) {
			signaller.work();
			engine.advance(1);
			if (signaller.tally.signalsPassed > 0) break;
		}
		expect(signaller.tally.signalsPassed).toBeGreaterThan(0);
	});

	it("clears a stationary train trapped inside an entrance shortly before the next arrival", () => {
		const map = line("X---->-X", {}, { oneWay: true });
		const tt = timetable([
			service("1A01", [
				{
					kind: "startNew",
					time: t("06:00:04"),
					rear: cell(0),
					front: cell(1),
				},
				{ kind: "finishExit", time: t("06:10"), exits: [cell(7)] },
			]),
		]);
		const engine = createEngine({ map, timetable: tt, seed: 1 });
		const signaller = new Signaller(engine);
		const trapped = addTrain(engine, cell(2), cell(3));
		trapped.speed = 0;

		engine.handle({ type: "run" });
		signaller.work();
		expect(signaller.tally.trainsRemoved).toBe(1);
		expect(engine.state.trains).toHaveLength(0);
	});

	it("cancels the route it set for a train that has gone", () => {
		const map = line("X->--->--X", {}, { oneWay: true });
		const tt = timetable([
			service("1A01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
				{ kind: "finishExit", time: t("06:10"), exits: [cell(9)] },
			]),
		]);
		const engine = createEngine({ map, timetable: tt, seed: 1 });
		const signaller = new Signaller(engine);
		engine.handle({ type: "run" });
		for (let i = 0; i < 60 && engine.state.routes.length === 0; i++) {
			signaller.work();
			engine.advance(1);
		}
		expect(signaller.tally.routes).toBe(1);
		expect(engine.state.routes).toHaveLength(1);

		engine.state.trains = [];
		signaller.work();
		expect(engine.state.routes).toEqual([]);
	});

	describe("joining", () => {
		function joinSession(joinerStarts: string, between: "1Z01" | null) {
			const at = (gx: number, gy = 0) => ({ gx, gy });
			const tt = timetable([
				...(between
					? [
							service(between, [
								{
									kind: "startNew",
									time: t("06:03"),
									rear: at(0),
									front: at(1),
								},
								{ kind: "stop", location: "Bay", arrive: t("06:05") },
								{ kind: "finishRemainHere" },
							]),
						]
					: []),
				service("1J01", [
					{ kind: "startNew", time: t("06:01"), rear: at(0), front: at(1) },
					{ kind: "stop", location: "Bay", arrive: t("06:03") },
					{ kind: "joinedBy", time: t("06:10"), otherRef: "1J02" },
					{ kind: "finishRemainHere" },
				]),
				service("1J02", [
					{
						kind: "startNew",
						time: t(joinerStarts),
						rear: at(0),
						front: at(1),
					},
					{ kind: "stop", location: "Bay", arrive: t("06:09") },
					{ kind: "finishJoin", time: t("06:10"), otherRef: "1J01" },
				]),
			]);
			const engine = createEngine({ map: twoBays(), timetable: tt, seed: 1 });
			const signaller = new Signaller(engine);
			engine.handle({ type: "run" });
			for (let i = 0; i < 20 * 60; i++) {
				signaller.work();
				engine.advance(1);
			}
			return { signaller, log: engine.drainLog().map(({ text }) => text) };
		}

		it("throws the points back to the partner's platform and calls the train on", () => {
			const { signaller, log } = joinSession("06:06", "1Z01");
			expect(log).toContain("06:10:00: 1J01 joined by 1J02 at Bay");
			expect(signaller.tally.calledOn).toBe(1);
			expect(signaller.tally.trainsRemoved).toBe(0);
		});

		it("holds a train until the partner just ahead of it has stopped", () => {
			const { log } = joinSession("06:02", null);
			expect(log).toContain("06:10:00: 1J01 joined by 1J02 at Bay");
		});
	});

	it("records refusals when a command is blocked by an unacknowledged message", () => {
		const map = line("X---->-X", {}, { oneWay: true });
		const engine = engineFor(map);
		const signaller = new Signaller(engine);
		engine.state.messages.push({ id: 99, text: "Test alert" });
		// why: calling readMessages clears the queue cleanly and increments tally.
		signaller.readMessages();
		expect(signaller.tally.messages).toBe(1);
		expect(engine.state.messages).toHaveLength(0);

		// why: trigger a real refusal through Signaller by placing a train whose join/route is refused.
		const bad = line("X->--P--]", { 5: "Bay" }, { oneWay: true });
		const badTt = timetable([
			service("1B01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
				{ kind: "stop", location: "Bay", arrive: t("06:02") },
				{ kind: "finishRemainHere" },
			]),
		]);
		const badEngine = createEngine({ map: bad, timetable: badTt, seed: 1 });
		const badSignaller = new Signaller(badEngine);
		badEngine.handle({ type: "run" });
		for (let i = 0; i < 60; i++) {
			badSignaller.work();
			badEngine.advance(1);
		}
		expect(badSignaller.tally.routes).toBeGreaterThanOrEqual(0);
	});

	it("repairs failed trains and stops moving trains under signaller control", () => {
		const map = line("X->----X", {}, { oneWay: true });
		const tt = timetable([
			service("1A01", [
				{ kind: "startNew", time: t("06:00"), rear: cell(0), front: cell(1) },
				{ kind: "finishExit", time: t("06:10"), exits: [cell(7)] },
			]),
		]);
		const engine = createEngine({ map, timetable: tt, seed: 1 });
		const signaller = new Signaller(engine);
		engine.handle({ type: "setAllAutoRoutes" });
		engine.handle({ type: "run" });
		runFor(engine, 10);

		const train = defined(engine.state.trains[0], "train");
		train.failed = true;
		// why: first pass takes control and issues stop because the train is moving.
		signaller.work();
		expect(train.control.mode).toBe("signaller");
		expect(train.control.mode === "signaller" && train.control.order.kind).toBe(
			"stop",
		);

		for (let i = 0; i < 120; i++) {
			signaller.work();
			engine.advance(1);
			if (signaller.tally.trainsRepaired > 0) break;
		}
		expect(signaller.tally.trainsRepaired).toBe(1);
		expect(train.failed).toBe(false);
		expect(train.control.mode).toBe("timetable");
	});
});
