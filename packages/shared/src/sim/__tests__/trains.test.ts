import { describe, expect, it } from "vitest";
import { defined } from "../../railway/__tests__/test-helpers";
import { addTrain, CELL, cell, engineFor, frontCell, line } from "./fixtures";

function running(map: ReturnType<typeof line>) {
	const engine = engineFor(map);
	engine.handle({ type: "run" });
	return engine;
}

describe("a train at a signal", () => {
	it("waits in the cell before a red signal", () => {
		const engine = running(line("X-->--X"));
		const train = addTrain(engine, cell(1), cell(2));
		engine.advance(30);
		expect(train.speed).toBe(0);
		expect(train.wait).toBe("signal");
		expect(frontCell(engine, train)).toEqual(cell(2));
	});

	it("leaves when a route clears the signal, and leaves the railway", () => {
		const engine = running(line("X-->--X"));
		const train = addTrain(engine, cell(1), cell(2));
		engine.advance(5);
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(3),
			to: cell(6),
			kind: "preferred",
		});
		engine.advance(5);
		expect(train.speed).toBeGreaterThan(0);
		engine.advance(300);
		expect(engine.state.trains).toHaveLength(0);
		// The route was taken away under the train.
		expect(engine.state.routes).toHaveLength(0);
	});

	it("keeps an automatic route after the train has gone", () => {
		const engine = running(line("X-->--X"));
		addTrain(engine, cell(1), cell(2));
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(3),
			to: cell(6),
			kind: "auto",
		});
		engine.advance(300);
		expect(engine.state.trains).toHaveLength(0);
		expect(engine.state.routes).toHaveLength(1);
	});

	it("puts the signal back to red behind the train", () => {
		const engine = running(line("X-->------X"));
		addTrain(engine, cell(1), cell(2));
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(3),
			to: cell(10),
			kind: "auto",
		});
		engine.advance(20);
		expect(engine.view().signals[0]?.aspect).toBe(0);
	});
});

describe("braking", () => {
	it("stops short of a red signal from line speed", () => {
		const engine = running(line(`X-${"-".repeat(30)}>-X`));
		const train = addTrain(engine, cell(1), cell(2));
		let top = 0;
		for (let i = 0; i < 600; i++) {
			engine.advance(1);
			top = Math.max(top, train.speed);
		}
		expect(top * 3.6).toBeGreaterThan(100);
		expect(train.wait).toBe("signal");
		expect(frontCell(engine, train)).toEqual(cell(31));
		expect(train.frontM).toBeCloseTo(100, 3);
	});

	it("creeps up to a red signal without passing it, however weak its brakes", () => {
		// A heavy freight: 0.2 m/s² of brake, so its last metres are a crawl.
		const engine = running(line(`X-${"-".repeat(6)}>-X`));
		const train = addTrain(engine, cell(1), cell(2), {
			massTonnes: 1500,
			brakeForceTonnes: 30,
			startSpeedKmh: 30,
		});
		engine.advance(600);
		expect(train.status).toBe("waiting");
		expect(train.wait).toBe("signal");
		expect(engine.state.counters.spads).toBe(0);
	});

	it("stops at the end of buffers", () => {
		const engine = running(line("X------]"));
		const train = addTrain(engine, cell(1), cell(2));
		engine.advance(300);
		expect(train.wait).toBe("buffers");
		expect(frontCell(engine, train)).toEqual(cell(7));
	});

	it("keeps to a speed limit", () => {
		const map = line("X------------X");
		for (let gx = 1; gx <= 12; gx++)
			map.getTrackAt(gx * CELL, 0)?.setTrackMainSpeed(40);
		const engine = running(map);
		const train = addTrain(engine, cell(1), cell(2));
		let top = 0;
		for (let i = 0; i < 100; i++) {
			engine.advance(1);
			top = Math.max(top, train.speed);
		}
		expect(top * 3.6).toBeLessThanOrEqual(40 + 1e-6);
		expect(top * 3.6).toBeGreaterThan(39);
	});

	it("enters from an exit at speed", () => {
		const engine = running(line("X---------X"));
		const train = addTrain(engine, cell(0), cell(1), { startSpeedKmh: 60 });
		expect(train.speed * 3.6).toBeCloseTo(60);
		engine.advance(10);
		expect(frontCell(engine, train).gx).toBeGreaterThan(0);
	});
});

describe("signals passed at danger", () => {
	it("passes a signal that went red too close to stop, and stops", () => {
		const engine = running(line("X--->------X"));
		const train = addTrain(engine, cell(1), cell(2));
		engine.handle({
			type: "setRoute",
			via: [],
			from: cell(4),
			to: cell(11),
			kind: "auto",
		});
		while (!(frontCell(engine, train).gx === 3 && train.frontM > 92))
			engine.advance(0.1);
		addTrain(engine, cell(7), cell(8));
		engine.advance(5);
		expect(train.status).toBe("spad");
		expect(train.speed).toBe(0);
		expect(engine.state.counters.spads).toBe(1);
	});
});

describe("the train view", () => {
	it("lays the train back from its front over its length", () => {
		const engine = engineFor(line("X----X"));
		addTrain(engine, cell(1), cell(2));
		const view = defined(engine.view().trains[0], "trains[0]");
		expect(view.segs.map((s) => [s.gx, s.from, s.to])).toEqual([
			[1, 0, 1],
			[2, 0, 1],
		]);
	});

	it("stays two cells long over short track while it runs", () => {
		const map = line(`X${"-".repeat(12)}X`);
		for (let gx = 0; gx <= 13; gx++) {
			defined(map.getTrackAt(gx * CELL, 0), `track ${gx}`).setTrackMainLength(
				40,
			);
		}
		const engine = running(map);
		const train = addTrain(engine, cell(1), cell(2));
		for (let i = 0; i < 40 && engine.state.trains.length > 0; i++) {
			engine.advance(0.5);
			const view = engine.view().trains[0];
			if (!view || frontCell(engine, train).gx >= 13) break;
			const cells = view.segs.reduce((sum, s) => sum + s.to - s.from, 0);
			expect(cells).toBeCloseTo(2, 6);
			expect(train.segs.length).toBeLessThanOrEqual(3);
		}
		expect(frontCell(engine, train).gx).toBeGreaterThan(4);
	});
});

describe("a train right behind another", () => {
	/** Both under signaller control, the one behind waiting for the one ahead to move off. */
	function lineJustCleared({ movesFirst }: { movesFirst: "ahead" | "behind" }) {
		const engine = running(line("X----------X"));
		const ahead = addTrain(engine, cell(4), cell(5));
		const behind = addTrain(engine, cell(1), cell(2));
		if (movesFirst === "behind") engine.state.trains.reverse();
		for (const { id: trainId } of [ahead, behind]) {
			engine.handle({ type: "takeControl", trainId });
		}
		engine.handle({ type: "moveForwards", trainId: behind.id });
		engine.advance(60);
		expect(behind).toMatchObject({ speed: 0, wait: "train" });
		expect(frontCell(engine, behind)).toEqual(cell(3));

		engine.handle({ type: "moveForwards", trainId: ahead.id });
		const rear = ahead.segs[0];
		for (let i = 0; i < 600 && ahead.segs[0] === rear; i++) {
			expect(behind.speed).toBe(0);
			engine.advance(0.1);
		}
		expect(ahead.segs[0]).not.toBe(rear);
		return { engine, behind };
	}

	// Trains move one after another, so what one step has already done counts for the trains still to move in it.
	it("sets off in the same step the line clears, if it moves second", () => {
		const { behind } = lineJustCleared({ movesFirst: "ahead" });
		expect(behind.speed).toBeGreaterThan(0);
	});

	it("sets off a step later if it moves first", () => {
		const { engine, behind } = lineJustCleared({ movesFirst: "behind" });
		expect(behind.speed).toBe(0);
		engine.advance(0.1);
		expect(behind.speed).toBeGreaterThan(0);
	});
});
