import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
	parseSerializedMap,
	parseTimetable,
	validateTimetable,
} from "@rail-op-sim/shared";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	convertRailosFiles,
	RailosImportError,
	type RailosSourceFile,
} from "#/lib/railosImport";

/** why: the real files are large, so CI runs a twentieth of the shared fuzz count; FC_RUNS and FC_SEED work the same way. */
const params = (): fc.Parameters<unknown> => {
	const runs = Number(process.env.FC_RUNS || 1000);
	const seed = Number(process.env.FC_SEED);
	return {
		numRuns: Math.max(1, Math.round(runs / 20)),
		...(Number.isInteger(seed) ? { seed } : {}),
	};
};

const realText = (name: string): string =>
	new TextDecoder("latin1").decode(
		readFileSync(
			fileURLToPath(
				new URL(`../../../../../test-data/${name}`, import.meta.url),
			),
		),
	);

/** why: one conversion of the real railway takes tens of milliseconds, so even a short run needs more than vitest's 5 s default. */
const TIMEOUT_MS = 60_000;

const RLY = realText("Lea Valley.rly");
const TTB = realText("Lea Valley Lines 2022.ttb");

const junk = fc.constantFrom(
	"",
	"1e3",
	"-0",
	"12abc",
	"abc",
	"\0",
	"99999999999999999999",
	"2147483647",
	"-1",
	"999",
);

/** why: replace, delete, duplicate or insert pieces of a real file, the damage a bad download or a hand edit does. */
function mutate(
	text: string,
	separator: RegExp | string,
	joiner = typeof separator === "string" ? separator : "",
): fc.Arbitrary<string> {
	const parts = text.split(separator);
	const edit = fc.record({
		at: fc.nat({ max: parts.length - 1 }),
		kind: fc.constantFrom("replace", "delete", "duplicate", "insert"),
		value: junk,
	});
	return fc.array(edit, { minLength: 1, maxLength: 6 }).map((edits) => {
		const out = [...parts];
		for (const { at, kind, value } of edits) {
			const i = at % Math.max(1, out.length);
			if (kind === "replace") out[i] = value;
			else if (kind === "delete") out.splice(i, 1);
			else if (kind === "duplicate") out.splice(i, 0, out[i] ?? "");
			else out.splice(i, 0, value);
		}
		return out.join(joiner);
	});
}

const file = (name: string, body: string): RailosSourceFile => ({
	name,
	bytes: Uint8Array.from(body, (c) => c.charCodeAt(0) & 0xff),
});

/** why: C6 and the gate, a damaged real file either imports as documents the loaders accept or is refused as RailosImportError. */
function importOrRefuse(source: RailosSourceFile) {
	try {
		return convertRailosFiles([source]);
	} catch (error) {
		expect(error).toBeInstanceOf(RailosImportError);
		return null;
	}
}

describe("RailOS import of damaged real files", () => {
	it(
		"a damaged Lea Valley railway imports as a loadable map or is refused",
		() => {
			fc.assert(
				fc.property(mutate(RLY, "\n"), (body) => {
					const result = importOrRefuse(file("Lea Valley.rly", body));
					if (result?.railway) {
						expect(() =>
							parseSerializedMap(result.railway?.data),
						).not.toThrow();
					}
				}),
				params(),
			);
		},
		TIMEOUT_MS,
	);

	it(
		"a damaged Lea Valley timetable imports as a loadable timetable or is refused",
		() => {
			fc.assert(
				fc.property(mutate(TTB, /(?<=[,;\0])/), (body) => {
					const result = importOrRefuse(
						file("Lea Valley Lines 2022.ttb", body),
					);
					const timetable = result?.timetable?.data;
					if (timetable) {
						expect(() =>
							validateTimetable(parseTimetable(timetable)),
						).not.toThrow();
					}
				}),
				params(),
			);
		},
		TIMEOUT_MS,
	);
});
