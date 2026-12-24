import { expect, it } from "vitest";
import { repeatHeadcode } from "../repeats";

it("advances a headcode's last two digits", () => {
	const service = {
		ref: "2C98",
		actions: [],
		repeat: { intervalMinutes: 5, headcodeIncrement: 1, count: 3 },
	};
	expect([0, 1, 2, 3].map((r) => repeatHeadcode(service, r))).toEqual([
		"2C98",
		"2C99",
		"2C00",
		"2C01",
	]);
});
