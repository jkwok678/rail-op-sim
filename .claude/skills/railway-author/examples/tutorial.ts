/**
 * The tutorial's railway: one line, worked left to right, with one station.
 * The app ships it as YAML in packages/app/src/scenarios/tutorial/, and
 * packages/app/src/lib/tutorial.ts names its signals and cells, so change them
 * together. Give the output files a .yaml name to write YAML.
 *
 *   .claude/skills/railway-author/scripts/run.sh \
 *     .claude/skills/railway-author/examples/tutorial.ts \
 *     packages/app/src/scenarios/tutorial/railway.yaml \
 *     packages/app/src/scenarios/tutorial/timetable.yaml
 *
 *   West ─ 1 2 3 ─ Signal 1 (4) ─ … Elmfield 8–10 … ─ Signal 2 (12) ─ 13 14 ─ East
 */

import { readFileSync, writeFileSync } from "node:fs";
import { Text } from "../../../../packages/shared/src/railway/element";
import { ExitType, SignalType } from "../../../../packages/shared/src/railway/enums";
import { stringify } from "../../../../packages/app/node_modules/yaml/dist/index.js";
import {
	at,
	c,
	DEFAULT_FONT,
	direct,
	exit,
	name,
	newRailway,
	Platform,
	platform,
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
run(map, c(5, 0), c(11, 0));
signal(map, c(12, 0), SignalType.SIGNALRIGHT);
run(map, c(13, 0), c(14, 0));
exit(map, c(15, 0), ExitType.EXITRIGHT);

const station = [c(8, 0), c(9, 0), c(10, 0)];
for (const cell of station) platform(map, cell, Platform.UP);
const stationName = name(map, station, "Elmfield");
stationName.setLocationX(7.6);
stationName.setLocationY(1);

const label = (gx: number, gy: number, text: string) =>
	map.addText(new Text(gx, gy, text, { ...DEFAULT_FONT }));
label(-0.4, 1, "West");
label(3, -1, "Signal 1");
label(11, -1, "Signal 2");
label(13.9, 1, "East");

direct(map, c(0, 0), c(15, 0));

writeDocuments({
	map,
	mapPath,
	timetable: timetable({
		title: "Tutorial",
		startTime: at("08:00"),
		services: [
			{
				ref: "1T01",
				description: "West to East, calling at Elmfield",
				train: {
					startSpeedKmh: 60,
					maxSpeedKmh: 80,
					massTonnes: 100,
					brakeForceTonnes: 50,
					powerKw: 1000,
				},
				actions: [
					{ kind: "startNew", time: at("08:00"), rear: c(0, 0), front: c(1, 0) },
					{
						kind: "stop",
						location: "Elmfield",
						arrive: at("08:01"),
						depart: at("08:02"),
					},
					{ kind: "finishExit", time: at("08:03"), exits: [c(15, 0)] },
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
