/**
 * why: the railways a new user can operate without building anything. Each
 * document is a lazy import, so the welcome screen does not pull hundreds of
 * kilobytes of YAML into the first load.
 */

type TextLoader = () => Promise<{ default: string }>;

export interface ScenarioTimetable {
	id: string;
	label: string;
	services: number;
	load: TextLoader;
}

export interface Scenario {
	id: string;
	name: string;
	description: string;
	credit: string;
	railway: TextLoader;
	timetables: readonly ScenarioTimetable[];
	/** why: the timetable the RailOS release's own session opens. */
	defaultTimetable: string;
}

export const SCENARIOS: readonly Scenario[] = [
	{
		id: "llandudno-junction",
		name: "Llandudno Junction",
		description:
			"The railway around Llandudno Junction in North Wales: the North Wales Coast line and the Conwy Valley branch.",
		credit: "By Krizar, with Daniel Gill, for RailOS",
		railway: () => import("./llandudno-junction/railway.yaml?raw"),
		defaultTimetable: "fri-0700-1100",
		timetables: [
			{
				id: "fri-0700-1100",
				label: "Friday 07:00–11:00",
				services: 26,
				load: () =>
					import("./llandudno-junction/timetables/fri-0700-1100.yaml?raw"),
			},
			{
				id: "0600",
				label: "From 06:00",
				services: 96,
				load: () => import("./llandudno-junction/timetables/0600.yaml?raw"),
			},
			{
				id: "0800",
				label: "From 08:00",
				services: 82,
				load: () => import("./llandudno-junction/timetables/0800.yaml?raw"),
			},
			{
				id: "1000",
				label: "From 10:00",
				services: 73,
				load: () => import("./llandudno-junction/timetables/1000.yaml?raw"),
			},
			{
				id: "1200",
				label: "From 12:00",
				services: 60,
				load: () => import("./llandudno-junction/timetables/1200.yaml?raw"),
			},
			{
				id: "1400",
				label: "From 14:00",
				services: 45,
				load: () => import("./llandudno-junction/timetables/1400.yaml?raw"),
			},
			{
				id: "1600",
				label: "From 16:00",
				services: 33,
				load: () => import("./llandudno-junction/timetables/1600.yaml?raw"),
			},
			{
				id: "1800",
				label: "From 18:00",
				services: 24,
				load: () => import("./llandudno-junction/timetables/1800.yaml?raw"),
			},
		],
	},
];

/** why: kept out of `SCENARIOS`, because it only makes sense with the tutorial's steps beside it. */
export const TUTORIAL: Scenario = {
	id: "tutorial",
	name: "the tutorial",
	description: "One line with one station and one train.",
	credit: "",
	railway: () => import("./tutorial/railway.yaml?raw"),
	defaultTimetable: "0800",
	timetables: [
		{
			id: "0800",
			label: "Tutorial",
			services: 1,
			load: () => import("./tutorial/timetable.yaml?raw"),
		},
	],
};

/** why: kept out of `SCENARIOS` for the same reason. */
export const PASSING_LOOP: Scenario = {
	id: "passing-loop",
	name: "the passing loop tutorial",
	description: "A single line with a passing loop and two trains.",
	credit: "",
	railway: () => import("./passing-loop/railway.yaml?raw"),
	defaultTimetable: "0800",
	timetables: [
		{
			id: "0800",
			label: "Passing loop tutorial",
			services: 2,
			load: () => import("./passing-loop/timetable.yaml?raw"),
		},
	],
};
