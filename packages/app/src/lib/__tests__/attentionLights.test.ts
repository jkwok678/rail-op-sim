import { describe, expect, it } from "vitest";
import { attentionLights, trainAttention } from "#/lib/attentionLights";
import { simView, trainView } from "./test-helpers";

describe("trainAttention", () => {
	it("raises no light for an ordinary train", () => {
		expect(trainAttention(trainView())).toBeNull();
		expect(trainAttention(trainView({ status: "dwelling" }))).toBeNull();
		expect(trainAttention(trainView({ status: "finished" }))).toBeNull();
		expect(
			trainAttention(trainView({ status: "waiting", wait: "train" })),
		).toBeNull();
	});

	it("maps a crash, a derailment and a SPAD to their lights", () => {
		expect(trainAttention(trainView({ status: "crashed" }))).toBe("crash");
		expect(trainAttention(trainView({ status: "derailed" }))).toBe("derail");
		expect(trainAttention(trainView({ status: "spad" }))).toBe("spad");
	});

	it("lights a failed train even as it coasts, unless it is wrecked", () => {
		expect(trainAttention(trainView({ failed: true }))).toBe("failed");
		expect(
			trainAttention(trainView({ failed: true, status: "dwelling" })),
		).toBe("failed");
		expect(trainAttention(trainView({ failed: true, status: "crashed" }))).toBe(
			"crash",
		);
	});

	it("lights a train stopped at a signal, or the call-on light if it can be called on", () => {
		const stopped = { status: "waiting", wait: "signal" } as const;
		expect(trainAttention(trainView(stopped))).toBe("signalStop");
		expect(
			trainAttention(trainView({ ...stopped, callingOnAllowed: true })),
		).toBe("callOn");
	});

	it("does not light a call-on that has been taken up and is moving", () => {
		expect(
			trainAttention(trainView({ status: "running", callingOnAllowed: true })),
		).toBeNull();
	});

	it("lights buffers for a train on its timetable, not one under the signaller", () => {
		const atBuffers = { status: "waiting", wait: "buffers" } as const;
		expect(trainAttention(trainView(atBuffers))).toBe("buffers");
		expect(
			trainAttention(trainView({ ...atBuffers, signallerControl: true })),
		).toBeNull();
	});

	it("does not light buffers for a train that is dwelling at them as booked", () => {
		expect(
			trainAttention(trainView({ status: "dwelling", wait: "buffers" })),
		).toBeNull();
	});
});

describe("attentionLights", () => {
	it("is empty without a view or without trouble", () => {
		expect(attentionLights(null).size).toBe(0);
		expect(attentionLights(simView({ trains: [trainView()] })).size).toBe(0);
	});

	it("lights each state once however many trains are in it", () => {
		const view = simView({
			trains: [
				trainView({ id: 1, status: "waiting", wait: "signal" }),
				trainView({ id: 2, status: "waiting", wait: "signal" }),
				trainView({ id: 3, status: "crashed" }),
			],
		});
		expect([...attentionLights(view)].sort()).toEqual(["crash", "signalStop"]);
	});

	it("lights the crossing while a hand-lowered one is forgotten", () => {
		const crossing = {
			subtype: "STRAIGHTH",
			cells: [{ gx: 3, gy: 0 }],
			barriers: "down" as const,
			manual: true,
		};
		const forgotten = simView({
			levelCrossings: [{ ...crossing, forgotten: true }],
		});
		const tended = simView({
			levelCrossings: [{ ...crossing, forgotten: false }],
		});
		expect(attentionLights(forgotten).has("crossing")).toBe(true);
		expect(attentionLights(tended).has("crossing")).toBe(false);
	});
});
