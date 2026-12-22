import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { beforeAll, it } from "vitest";
import { parse } from "yaml";

type Shared = typeof import("@rail-op-sim/shared");

// Run by hand with `pnpm --filter @rail-op-sim/app bench`, before and after a
// change to the engine. CI machines are too noisy for a limit on these times to
// mean anything.

const ROOT = new URL("../../../../../", import.meta.url);
const SCENARIO = "packages/app/src/scenarios/llandudno-junction";
const RAILWAYS = [
	{
		name: "Llandudno Junction",
		railway: `${SCENARIO}/railway.yaml`,
		timetable: `${SCENARIO}/timetables/0600.yaml`,
	},
	{
		name: "Lea Valley",
		railway: "test-data/Lea Valley.railway.yaml",
		timetable: "test-data/Lea Valley Lines 2022.timetable.yaml",
	},
];

/** Long enough for trains to be out on the railway. */
const WARM_UP_S = 30 * 60;

const pathOf = (file: string) => fileURLToPath(new URL(file, ROOT));
const read = (file: string): unknown =>
	parse(readFileSync(pathOf(file), "utf8"));

let shared: Shared;

// Vitest makes every call to an imported function slower, by enough to hide the
// engine's own time. Bundled, as the app ships it, the engine runs at full speed.
beforeAll(async () => {
	const outDir = pathOf("packages/app/node_modules/.engine-bench");
	await build({
		configFile: false,
		publicDir: false,
		logLevel: "error",
		ssr: { noExternal: true },
		build: {
			ssr: pathOf("packages/shared/src/index.ts"),
			outDir,
			rolldownOptions: { output: { entryFileNames: "shared.mjs" } },
		},
	});
	shared = await import(/* @vite-ignore */ `${outDir}/shared.mjs`);
});

it.for(RAILWAYS)("$name", async ({ railway, timetable: tt }, { bench }) => {
	const { createEngine } = shared;
	const map = new shared.Map();
	shared.deserializeMap(shared.parseSerializedMap(read(railway)), map);
	const timetable = shared.parseTimetable(read(tt));

	const warm = createEngine({ map, timetable });
	warm.handle({ type: "setAllAutoRoutes" });
	warm.handle({ type: "run" });
	warm.advance(WARM_UP_S);
	const snapshot = warm.snapshot();

	let engine = warm;
	// Every sample is the same minute of the timetable: 600 steps.
	await bench(
		"one minute of timetable",
		{
			beforeEach: () => {
				engine = createEngine({ map, timetable, snapshot });
				engine.handle({ type: "run" });
			},
		},
		() => engine.advance(60),
	).run();
});
