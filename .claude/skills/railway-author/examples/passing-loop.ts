/**
 * The railway of the "Pass two trains" tutorial: a single line with a passing
 * loop at its one station. The app ships it as YAML in
 * packages/app/src/scenarios/passing-loop/, and packages/app/src/lib/passTutorial.ts
 * names its signals and cells, so change them together.
 *
 *   .claude/skills/railway-author/scripts/run.sh \
 *     .claude/skills/railway-author/examples/passing-loop.ts \
 *     packages/app/src/scenarios/passing-loop/railway.yaml \
 *     packages/app/src/scenarios/passing-loop/timetable.yaml
 *
 *   gy=1                      8 ─ Oakley 10–12 ─ Signal 2 (14) ─ 16
 *                            /                                     \
 *   gy=0  West ─ Signal 1 (4) ─ 7 ─ Signal 4 (9) ─ Oakley 10–12 ─ 17 ─ Signal 3 (20) ─ East (24)
 */

import { readFileSync, writeFileSync } from "node:fs";
import { Text } from "../../../../packages/shared/src/railway/element";
import {
	CurvedType,
	ExitType,
	SignalType,
	SwitchType,
} from "../../../../packages/shared/src/railway/enums";
import { stringify } from "../../../../packages/app/node_modules/yaml/dist/index.js";
import {
	at,
	c,
	curve,
	DEFAULT_FONT,
	direct,
	exit,
	name,
	newRailway,
	Platform,
	platform,
	points,
	run,
	signal,
	timetable,
	writeDocuments,
} from "../scripts/authoring";

const mapPath = process.argv[2] ?? "out/railway.json";
const timetablePath = process.argv[3] ?? "out/timetable.json";

const map = newRailway();
exit(map, c(0, 0), ExitType.EXITLEFT);
run(map, c(1, 0), c(3, 0));
signal(map, c(4, 0), SignalType.SIGNALRIGHT);
run(map, c(5, 0), c(6, 0));
points(map, c(7, 0), SwitchType.SWITCH1);

curve(map, c(8, 1), CurvedType.CURVE1);
run(map, c(9, 1), c(13, 1));
signal(map, c(14, 1), SignalType.SIGNALRIGHT);
run(map, c(15, 1), c(15, 1));
curve(map, c(16, 1), CurvedType.CURVE2);

run(map, c(8, 0), c(8, 0));
signal(map, c(9, 0), SignalType.SIGNALLEFT);
run(map, c(10, 0), c(16, 0));

points(map, c(17, 0), SwitchType.SWITCH2);
run(map, c(18, 0), c(19, 0));
signal(map, c(20, 0), SignalType.SIGNALLEFT);
run(map, c(21, 0), c(23, 0));
exit(map, c(24, 0), ExitType.EXITRIGHT);

const upper = [c(10, 1), c(11, 1), c(12, 1)];
const lower = [c(10, 0), c(11, 0), c(12, 0)];
for (const cell of upper) platform(map, cell, Platform.UP);
for (const cell of lower) platform(map, cell, Platform.DOWN);
const stationName = name(map, [...upper, ...lower], "Oakley");
stationName.setLocationX(10);
stationName.setLocationY(-1);

const label = (gx: number, gy: number, text: string) =>
	map.addText(new Text(gx, gy, text, { ...DEFAULT_FONT }));
label(-0.4, 1, "West");
label(3, -1, "Signal 1");
label(13, 2, "Signal 2");
label(19, -1, "Signal 3");
label(7, -1, "Signal 4");
label(22.9, 1, "East");

// Each side of the loop is worked one way, so a preferred route picks the right one.
direct(map, c(0, 0), c(9, 1));
direct(map, c(9, 1), c(24, 0));
direct(map, c(24, 0), c(10, 0));
direct(map, c(10, 0), c(0, 0));

const train = {
	startSpeedKmh: 60,
	maxSpeedKmh: 80,
	massTonnes: 100,
	brakeForceTonnes: 50,
	powerKw: 1000,
};
const call = {
	kind: "stop" as const,
	location: "Oakley",
	arrive: at("08:02"),
	depart: at("08:03"),
};

writeDocuments({
	map,
	mapPath,
	timetable: timetable({
		title: "Passing loop tutorial",
		startTime: at("08:00"),
		services: [
			{
				ref: "1T01",
				description: "West to East, calling at Oakley",
				train: { ...train },
				actions: [
					{ kind: "startNew", time: at("08:00"), rear: c(0, 0), front: c(1, 0) },
					{ ...call },
					{ kind: "finishExit", time: at("08:05"), exits: [c(24, 0)] },
				],
			},
			{
				ref: "1T02",
				description: "East to West, calling at Oakley",
				train: { ...train },
				actions: [
					{
						kind: "startNew",
						time: at("08:00"),
						rear: c(24, 0),
						front: c(23, 0),
					},
					{ ...call },
					{ kind: "finishExit", time: at("08:05"), exits: [c(0, 0)] },
				],
			},
		],
	}),
	timetablePath,
});

for (const path of [mapPath, timetablePath]) {
	if (path.endsWith(".yaml")) {
		writeFileSync(path, stringify(JSON.parse(readFileSync(path, "utf8"))));
	}
}
