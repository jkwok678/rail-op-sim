import fc from "fast-check";
import {
	type ActiveInput,
	buildRly,
	type InactiveInput,
	type PictureInput,
	type PrefDirInput,
	type TextInput,
} from "./railos-builders";

/** why: mostly real pieces so the build stage is reached, with a tail of tags RailOS never writes. */
const wildTag = fc.oneof(
	{ weight: 9, arbitrary: fc.integer({ min: 1, max: 146 }) },
	{
		weight: 1,
		arbitrary: fc.oneof(
			fc.constantFrom(0, 17, -1, 147),
			fc.integer({ min: 148, max: 400 }),
		),
	},
);

const inactiveTag = fc.oneof(
	{
		weight: 8,
		arbitrary: fc.constantFrom(76, 77, 78, 79, 96, 97, 110, 124, 131, 144),
	},
	{ weight: 2, arbitrary: wildTag },
);

/** why: a small grid makes pieces collide on one cell often; the extremes are RailOS's own coordinate limits. */
const coord = fc.oneof(
	{ weight: 9, arbitrary: fc.integer({ min: -3, max: 3 }) },
	{
		weight: 1,
		arbitrary: fc.constantFrom(999999, -1000001, 2147483647, -2147483648),
	},
);

const name = fc.constantFrom("", "", "Central", "Depot", "Subway");
const figure = fc.oneof(
	fc.integer({ min: 1, max: 500 }),
	fc.constantFrom(-1, 0, 100000),
);
const compass = fc.oneof(
	{ weight: 8, arbitrary: fc.constantFrom(1, 2, 3, 4, 6, 7, 8, 9) },
	{ weight: 2, arbitrary: fc.integer({ min: -3, max: 15 }) },
);
const label = fc.stringMatching(/^[ -~ -ÿ]{0,12}$/);

const activeWithoutTv = fc.record({
	tag: wildTag,
	h: coord,
	v: coord,
	partner: fc.integer({ min: -1, max: 14 }),
	lengths: fc.tuple(figure, figure),
	speeds: fc.tuple(figure, figure),
	locationName: name,
	activeName: name,
	marker: fc.constantFrom("", "3", "2", "G", "x"),
});

const inactive: fc.Arbitrary<InactiveInput> = fc.record({
	tag: inactiveTag,
	h: coord,
	v: coord,
	name,
});

const text: fc.Arbitrary<TextInput> = fc.record({
	x: fc.integer({ min: -100, max: 100 }),
	y: fc.integer({ min: -100, max: 100 }),
	text: label,
	font: fc.constantFrom("Arial", ""),
	size: fc.integer({ min: 0, max: 40 }),
	colour: fc.oneof(
		fc.integer({ min: 0, max: 0xffffff }),
		fc.constantFrom(-16777208, 0x1000000, 0xffffff),
	),
	style: fc.integer({ min: 0, max: 15 }),
});

const prefDir: fc.Arbitrary<PrefDirInput> = fc.record({
	tv: fc.integer({ min: -1, max: 14 }),
	eLink: compass,
	xLink: compass,
});

export interface RlyParts {
	active: ActiveInput[];
	inactive: InactiveInput[];
	texts: TextInput[];
	prefDirs: PrefDirInput[];
	home: [number, number];
	graphics: PictureInput[];
}

/** why: well-formed files with bad content reach the build stage, where plain random text never gets past the header. */
export const arbRlyParts: fc.Arbitrary<RlyParts> = fc.record({
	active: fc
		.array(activeWithoutTv, { minLength: 1, maxLength: 12 })
		.map((list) => list.map((el, tv): ActiveInput => ({ ...el, tv }))),
	inactive: fc.array(inactive, { maxLength: 8 }),
	texts: fc.array(text, { maxLength: 3 }),
	prefDirs: fc.array(prefDir, { maxLength: 6 }),
	home: fc.tuple(coord, coord),
	graphics: fc.array(
		fc.record({
			file: fc.constantFrom("logo.bmp", "map.png"),
			h: coord,
			v: coord,
		}),
		{ maxLength: 2 },
	),
});

export const arbRly: fc.Arbitrary<string> = arbRlyParts.map(buildRly);

const junkLine = fc.constantFrom(
	"",
	"1e3",
	"-0",
	"12abc",
	" 7 ",
	"abc",
	"\0",
	"\r",
	"99999999999999999999",
	"2147483647",
	"-2147483648",
	"**Active elements**",
);

type LineOp =
	| { kind: "delete"; at: number }
	| { kind: "duplicate"; at: number }
	| { kind: "swap"; at: number; with: number }
	| { kind: "replace"; at: number; value: string }
	| { kind: "insert"; at: number; value: string }
	| { kind: "truncate"; at: number };

const at = fc.nat();
const lineOp: fc.Arbitrary<LineOp> = fc.oneof(
	fc.record({ kind: fc.constant("delete"), at }),
	fc.record({ kind: fc.constant("duplicate"), at }),
	fc.record({ kind: fc.constant("swap"), at, with: at }),
	fc.record({ kind: fc.constant("replace"), at, value: junkLine }),
	fc.record({ kind: fc.constant("insert"), at, value: junkLine }),
	fc.record({ kind: fc.constant("truncate"), at }),
);

function applyLineOp(lines: string[], op: LineOp): string[] {
	if (lines.length === 0) return lines;
	const i = op.at % lines.length;
	const out = [...lines];
	switch (op.kind) {
		case "delete":
			out.splice(i, 1);
			break;
		case "duplicate":
			out.splice(i, 0, out[i] ?? "");
			break;
		case "swap": {
			const j = op.with % lines.length;
			[out[i], out[j]] = [out[j] ?? "", out[i] ?? ""];
			break;
		}
		case "replace":
			out[i] = op.value;
			break;
		case "insert":
			out.splice(i, 0, op.value);
			break;
		case "truncate":
			out.length = i;
			break;
	}
	return out;
}

/** why: line-level damage of a real-shaped file is what a bad download or a hand edit produces. */
export function mutateLines(
	source: fc.Arbitrary<string>,
): fc.Arbitrary<string> {
	return fc
		.tuple(source, fc.array(lineOp, { minLength: 1, maxLength: 4 }))
		.map(([body, ops]) => ops.reduce(applyLineOp, body.split("\n")).join("\n"));
}

/** why: plain Latin-1 noise only checks the header path, so it is the cheapest arbitrary and the least useful one. */
export const arbLatin1Junk = fc.string({
	unit: fc.integer({ min: 0, max: 0xff }).map((c) => String.fromCharCode(c)),
	maxLength: 200,
});

const ref = fc.constantFrom("1A01", "1A02", "2B10", "5Z99", "LONGREF123", "");
const place = fc.constantFrom("Central", "Depot", "Junction", "");
const clock = fc.oneof(
	{
		weight: 8,
		arbitrary: fc
			.tuple(fc.integer({ min: 0, max: 23 }), fc.integer({ min: 0, max: 59 }))
			.map(
				([h, m]) =>
					`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
			),
	},
	{
		weight: 2,
		arbitrary: fc.constantFrom("99:59", "6:00", "", "24:00", "ab:cd"),
	},
);
const cellId = fc
	.tuple(fc.integer({ min: -9, max: 9 }), fc.integer({ min: -9, max: 9 }))
	.map(
		([h, v]) =>
			`${h < 0 ? "N" : ""}${Math.abs(h)}-${v < 0 ? "N" : ""}${Math.abs(v)}`,
	);
const ttbNumber = fc.oneof(
	{ weight: 8, arbitrary: fc.integer({ min: 0, max: 2000 }).map(String) },
	{ weight: 2, arbitrary: fc.constantFrom("abc", "", "1e3", "-5", "Infinity") },
);
const start = fc.tuple(cellId, cellId).map(([a, b]) => `${a} ${b}`);

const ttbAction: fc.Arbitrary<string> = fc
	.tuple(
		fc.boolean(),
		fc.oneof(
			fc.tuple(clock, start).map(([t, s]) => `${t};Snt;${s}`),
			fc.tuple(clock, start).map(([t, s]) => `${t};Snt;${s};S`),
			fc.tuple(clock, place).map(([t, p]) => `${t};${p}`),
			fc.tuple(clock, clock, place).map(([t, u, p]) => `${t};${u};${p}`),
			fc.tuple(clock, place, ttbNumber).map(([t, p, n]) => `${t};${p};${n}`),
			fc.tuple(clock, place).map(([t, p]) => `${t};pas;${p}`),
			clock.map((t) => `${t};cdt`),
			fc.tuple(clock, place).map(([t, p]) => `${t};dsc;${p}`),
			fc.tuple(clock, ttbNumber).map(([t, n]) => `${t};cms;${n}`),
			fc
				.tuple(
					clock,
					fc.constantFrom(
						"fsp",
						"rsp",
						"jbo",
						"Fns",
						"Fjo",
						"F-nshs",
						"Sns",
						"Sfs",
						"Sns-fsh",
						"Frh-sh",
					),
					ref,
				)
				.map(([t, w, r]) => `${t};${w};${r}`),
			fc
				.tuple(
					clock,
					fc.constantFrom("fsp", "rsp"),
					ref,
					fc.oneof(
						fc
							.tuple(fc.nat({ max: 120 }), fc.nat({ max: 120 }))
							.map(([mass, power]) => `${mass}-${power}`),
						fc.constantFrom("", "50", "-", "half"),
					),
				)
				.map(([t, w, r, shares]) => `${t};${w};${r};${shares}`),
			fc
				.tuple(clock, fc.constantFrom("Snt-sh", "Sns-sh", "Fns-sh"), start, ref)
				.map(([t, w, s, r]) => `${t};${w};${w === "Snt-sh" ? s : r};${r}`),
			fc.tuple(clock, cellId, cellId).map(([t, a, b]) => `${t};Fer;${a} ${b}`),
			fc.constantFrom("Frh", "nonsense", ""),
			fc.tuple(clock).map(([t]) => `${t};bogus;x`),
			fc
				.tuple(ttbNumber, ttbNumber, ttbNumber)
				.map(([a, b, c]) => `R;${a};${b};${c}`),
		),
	)
	.map(([warn, field]) => `${warn ? "W" : ""}${field}`);

const ttbHeader = fc
	.tuple(
		ref,
		place,
		fc.option(fc.array(ttbNumber, { minLength: 5, maxLength: 6 })),
	)
	.map(([r, d, spec]) => [r, d, ...(spec ?? [])].join(";"));

/** why: an entry is a header and actions joined by commas, as RailOS saves a service. */
export const arbTtbEntry: fc.Arbitrary<string> = fc
	.tuple(ttbHeader, fc.array(ttbAction, { maxLength: 8 }))
	.map(([h, actions]) => [h, ...actions].join(","));

/** why: an empty or all-comma entry is RailOS's end-of-timetable marker, so a generated entry never is one. */
export const arbLiveTtbEntry = arbTtbEntry.filter(
	(e) => e.trim() !== "" && !/^[\s,]*$/.test(e) && !e.trim().startsWith("*"),
);

export const arbTtb: fc.Arbitrary<string> = fc
	.tuple(clock, fc.array(arbTtbEntry, { maxLength: 8 }))
	.map(([t, entries]) => ["RailOS timetable", t, ...entries, ""].join("\0"));

/** why: field-level damage inside entries, the way a hand-edited timetable goes wrong. */
export const arbTtbMutated: fc.Arbitrary<string> = fc
	.tuple(
		arbTtb,
		fc.array(fc.tuple(at, junkLine), { minLength: 1, maxLength: 4 }),
	)
	.map(([body, edits]) => {
		const fields = body.split(/(?=[,;\0])/);
		for (const [i, value] of edits) {
			const k = i % fields.length;
			const head = fields[k]?.[0] ?? "";
			fields[k] = /[,;\0]/.test(head) ? head + value : value;
		}
		return fields.join("");
	});
