import {
	createEngine,
	deserializeMap,
	type EngineSnapshot,
	type LogLine,
	Map as RailMap,
} from "@rail-op-sim/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyTimetable, lineMap } from "#/host/__tests__/fixture";
import { beepForWarnings } from "#/lib/warningSound";
import { useOperateStore } from "#/store/operate-store";
import { closeSimSession, startSimBridge } from "#/store/sim-bridge";
import { memoryTransports } from "#/transport/__tests__/memory";
import type { EngineToHost, HostToEngine } from "#/transport/types";

vi.mock("#/lib/warningSound", () => ({ beepForWarnings: vi.fn() }));

const plain = (text: string): LogLine => ({ time: 1, level: "info", text });
const shown = (text: string): LogLine => ({
	time: 1,
	level: "warning",
	text: `00:00:01 WARNING: ${text}`,
	screen: `00:00:01: ${text}`,
});

function open(snapshot?: EngineSnapshot) {
	const [host, engine] = memoryTransports<HostToEngine, EngineToHost>();
	startSimBridge(host, lineMap(), emptyTimetable, snapshot);
	return engine;
}

const texts = () => useOperateStore.getState().warnings.map((w) => w.text);

beforeEach(() => {
	useOperateStore.getState().reset();
	vi.mocked(beepForWarnings).mockClear();
});
afterEach(() => closeSimSession());

describe("warnings from the engine", () => {
	it("keeps only the lines marked for the screen, and beeps once for a batch", () => {
		const engine = open();
		engine.send({
			type: "log",
			lines: [plain("a"), shown("one"), shown("two")],
		});
		expect(texts()).toEqual(["00:00:01: one", "00:00:01: two"]);
		expect(useOperateStore.getState().log).toHaveLength(3);
		expect(beepForWarnings).toHaveBeenCalledTimes(1);
	});

	it("stays quiet for a batch with nothing to show", () => {
		const engine = open();
		engine.send({ type: "log", lines: [plain("a")] });
		expect(texts()).toEqual([]);
		expect(beepForWarnings).not.toHaveBeenCalled();
	});

	it("keeps the newest ten", () => {
		const engine = open();
		const lines = Array.from({ length: 12 }, (_, i) => shown(`w${i}`));
		engine.send({ type: "log", lines });
		expect(texts()).toHaveLength(10);
		expect(texts().at(0)).toBe("00:00:01: w2");
		expect(texts().at(-1)).toBe("00:00:01: w11");
	});

	it("removes one line and does not bring an older one back", () => {
		const engine = open();
		engine.send({
			type: "log",
			lines: Array.from({ length: 11 }, (_, i) => shown(`w${i}`)),
		});
		const seq = useOperateStore.getState().warnings.at(-1)?.seq ?? 0;
		useOperateStore.getState().removeWarning(seq);
		expect(texts()).toHaveLength(9);
		expect(texts()).not.toContain("00:00:01: w0");
	});

	it("starts a new session with none", () => {
		const engine = open();
		engine.send({ type: "log", lines: [shown("one")] });
		useOperateStore.getState().reset();
		expect(texts()).toEqual([]);
	});
});

describe("resuming a session", () => {
	const saved = (log: LogLine[]): EngineSnapshot => {
		const map = new RailMap();
		deserializeMap(lineMap(), map);
		return {
			...createEngine({ map, timetable: emptyTimetable }).snapshot(),
			log,
		};
	};

	it("logs the saved lines without showing or sounding them", () => {
		const engine = open(saved([shown("old"), plain("older")]));
		engine.send({
			type: "log",
			lines: [shown("old"), plain("older"), shown("new")],
		});
		expect(texts()).toEqual(["00:00:01: new"]);
		expect(useOperateStore.getState().log).toHaveLength(3);
		expect(beepForWarnings).toHaveBeenCalledTimes(1);
	});

	it("stays quiet when only the saved lines arrive", () => {
		const engine = open(saved([shown("old")]));
		engine.send({ type: "log", lines: [shown("old")] });
		expect(texts()).toEqual([]);
		expect(beepForWarnings).not.toHaveBeenCalled();
		engine.send({ type: "log", lines: [shown("later")] });
		expect(texts()).toEqual(["00:00:01: later"]);
	});
});
