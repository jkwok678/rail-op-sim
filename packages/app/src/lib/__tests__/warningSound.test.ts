// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEditorStore } from "#/store/editor-store";

interface FakeTone {
	frequency: { value: number };
	start: ReturnType<typeof vi.fn>;
	stop: ReturnType<typeof vi.fn>;
	connect: () => { connect: () => void };
}

function fakeAudio(state: string) {
	const tones: FakeTone[] = [];
	const resume = vi.fn(async () => {});
	class FakeContext {
		state = state;
		currentTime = 10;
		destination = {};
		resume = resume;
		createOscillator(): FakeTone {
			const tone: FakeTone = {
				frequency: { value: 0 },
				start: vi.fn(),
				stop: vi.fn(),
				connect: () => ({ connect: () => {} }),
			};
			tones.push(tone);
			return tone;
		}
		createGain() {
			return {
				gain: {
					setValueAtTime: () => {},
					linearRampToValueAtTime: () => {},
				},
			};
		}
	}
	vi.stubGlobal("AudioContext", FakeContext);
	return { tones, resume };
}

async function load() {
	vi.resetModules();
	return import("#/lib/warningSound");
}

beforeEach(() => useEditorStore.setState({ warningSound: true }));
afterEach(() => vi.unstubAllGlobals());

describe("warning sound", () => {
	it("plays three 1000 Hz tones of 200 ms on the audio clock", async () => {
		const { tones } = fakeAudio("running");
		const sound = await load();
		sound.primeWarningSound();
		sound.beepForWarnings();
		expect(tones).toHaveLength(3);
		expect(tones.map((t) => t.frequency.value)).toEqual([1000, 1000, 1000]);
		for (const t of tones) {
			const start = Number(t.start.mock.calls[0]?.[0]);
			const stop = Number(t.stop.mock.calls[0]?.[0]);
			expect(stop - start).toBeCloseTo(0.2);
		}
	});

	it("beeps once for warnings that arrive while it is sounding", async () => {
		const { tones } = fakeAudio("running");
		const sound = await load();
		sound.beepForWarnings();
		sound.beepForWarnings();
		expect(tones).toHaveLength(3);
	});

	it("stays silent while the browser keeps audio suspended, and asks it to resume on a gesture", async () => {
		const { tones, resume } = fakeAudio("suspended");
		const sound = await load();
		sound.beepForWarnings();
		expect(tones).toHaveLength(0);
		sound.primeWarningSound();
		expect(resume).toHaveBeenCalledTimes(1);
	});

	it("stays silent when the switch is off", async () => {
		const { tones } = fakeAudio("running");
		useEditorStore.setState({ warningSound: false });
		const sound = await load();
		sound.beepForWarnings();
		expect(tones).toHaveLength(0);
	});

	it("does nothing, and does not throw, where there is no audio", async () => {
		vi.stubGlobal("AudioContext", undefined);
		const sound = await load();
		expect(() => {
			sound.primeWarningSound();
			sound.beepForWarnings();
		}).not.toThrow();
	});

	it("does not throw when the audio context cannot be made or resumed", async () => {
		vi.stubGlobal(
			"AudioContext",
			class {
				constructor() {
					throw new Error("blocked");
				}
			},
		);
		const sound = await load();
		expect(() => {
			sound.primeWarningSound();
			sound.beepForWarnings();
		}).not.toThrow();
	});

	it("does not throw when resume is refused", async () => {
		const { resume } = fakeAudio("suspended");
		resume.mockRejectedValue(new Error("no"));
		const sound = await load();
		expect(() => sound.primeWarningSound()).not.toThrow();
		await Promise.resolve();
	});
});
