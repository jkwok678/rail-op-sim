import { pieceOf } from "../pieces";

/** why: a .ttb is NUL-separated entries (header text, start time, services, end), and building one by hand hides that. */
export const ttb = (...entries: string[]) =>
	["RailOS timetable", "06:00", ...entries, ""].join("\0");

export interface ActiveInput {
	tv: number;
	tag: number;
	h: number;
	v: number;
	partner?: number;
	lengths?: [number, number];
	speeds?: [number, number];
	locationName?: string;
	activeName?: string;
	marker?: string;
}

export interface InactiveInput {
	tag: number;
	h: number;
	v: number;
	name?: string;
}

export interface TextInput {
	x: number;
	y: number;
	text: string;
	font?: string;
	size?: number;
	/** why: as the file has it: 0xBBGGRR. */
	colour?: number;
	style?: number;
}

export interface PrefDirInput {
	tv: number;
	eLink: number;
	xLink: number;
}

function extraActiveFields(el: ActiveInput): string[] {
	const piece = pieceOf(el.tag);
	if (piece === "gap") return ["0", String(el.partner ?? -1)];
	if (piece === "signal") return ["0", "0"];
	if (piece === "points") return ["0"];
	return [];
}

function activeLines(el: ActiveInput): string[] {
	const [l0, l1] = el.lengths ?? [100, 100];
	const [s0, s1] = el.speeds ?? [100, 100];
	return [
		String(el.tv),
		String(el.tag),
		String(el.h),
		String(el.v),
		...extraActiveFields(el),
		String(l0),
		String(l1),
		String(s0),
		String(s1),
		el.locationName ?? "",
		el.activeName ?? "",
		el.marker ?? "",
	];
}

function inactiveLines(el: InactiveInput, idx: number): string[] {
	return [
		String(idx),
		String(el.tag),
		String(el.h),
		String(el.v),
		el.name ?? "",
		"",
	];
}

function textLines(t: TextInput): string[] {
	return [
		String(t.x),
		String(t.y),
		t.text,
		t.font ?? "Arial",
		String(t.size ?? 10),
		String(t.colour ?? 0),
		"0",
		String(t.style ?? 0),
	];
}

function prefDirLines(p: PrefDirInput, idx: number): string[] {
	return [
		String(idx),
		String(p.tv),
		String(p.eLink),
		"0",
		String(p.xLink),
		"0",
		"0",
		"0",
		"0",
		"0",
		"1",
		"",
	];
}

export interface PictureInput {
	file: string;
	h?: number;
	v?: number;
}

export function buildRly(opts: {
	active?: ActiveInput[];
	inactive?: InactiveInput[];
	texts?: TextInput[];
	prefDirs?: PrefDirInput[];
	home?: [number, number];
	graphics?: PictureInput[];
}): string {
	const active = opts.active ?? [];
	const inactive = opts.inactive ?? [];
	const texts = opts.texts ?? [];
	const prefDirs = opts.prefDirs ?? [];
	const graphics = opts.graphics ?? [];
	const [homeH, homeV] = opts.home ?? [0, 0];
	return [
		"v2.0",
		String(homeH),
		String(homeV),
		String(active.length),
		`**Active elements**${graphics.length > 0 ? "1" : ""}`,
		...active.flatMap(activeLines),
		String(inactive.length),
		"**Inactive elements**",
		...inactive.flatMap(inactiveLines),
		String(texts.length),
		...texts.flatMap(textLines),
		String(prefDirs.length),
		...prefDirs.flatMap(prefDirLines),
		...(graphics.length > 0 ? [String(graphics.length)] : []),
		...graphics.flatMap(({ file, h = 0, v = 0 }) => [
			file,
			String(h),
			String(v),
		]),
	].join("\n");
}
