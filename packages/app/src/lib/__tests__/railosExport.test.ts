import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
	convertRailosTimetable,
	encodeRailosText,
	writeRailosTimetable,
} from "@rail-op-sim/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadBlob } from "#/lib/documentFile";
import { exportRailosTimetable } from "#/lib/railosExport";
import { convertRailosFiles } from "#/lib/railosImport";
import { useImportNoticeStore } from "#/store/import-notice-store";
import { useTimetableStore } from "#/store/timetable-store";

vi.mock("#/lib/documentFile", () => ({ downloadBlob: vi.fn() }));

const NAME = "Lea Valley Lines 2022";

describe("Lea Valley .ttb round trip", () => {
	const original = readFileSync(
		fileURLToPath(
			new URL(`../../../../../test-data/${NAME}.ttb`, import.meta.url),
		),
	);
	const imported = convertRailosTimetable(original.toString("latin1"), {
		title: NAME,
	}).timetable;
	const { text, warnings } = writeRailosTimetable(imported);

	it("reads back as the same timetable, with nothing lost", () => {
		expect(warnings).toEqual([]);
		expect(convertRailosTimetable(text, { title: NAME }).timetable).toEqual(
			imported,
		);
	});

	it("is the original byte for byte, its 20 comments included, but for the two references the import renamed", () => {
		expect(imported.comments).toHaveLength(20);
		// why: one comment ends with a line break, which RailOS strips when it reads the entry.
		const entries = original
			.toString("latin1")
			.replace("~ECS~\r\n", "~ECS~")
			.split("\0");
		const written = Buffer.from(encodeRailosText(text))
			.toString("latin1")
			.split("\0");
		expect(written).toHaveLength(entries.length);
		const changed = written.filter((entry, i) => entry !== entries[i]);
		expect(changed.map((entry) => entry.split(";")[0])).toEqual([
			"2-5V60",
			"2-2H56",
		]);
		expect(
			written.map((entry) =>
				changed.includes(entry) ? entry.slice("2-".length) : entry,
			),
		).toEqual(entries);
	});
});

describe("exportRailosTimetable", () => {
	const before = useTimetableStore.getState().timetable;

	afterEach(() => {
		vi.clearAllMocks();
		useTimetableStore.setState({ timetable: before });
		useImportNoticeStore.getState().dismiss();
	});

	const exportOf = async (title: string | undefined, location: string) => {
		useTimetableStore.setState({
			timetable: {
				version: 1,
				...(title === undefined ? {} : { title }),
				startTime: 6 * 3600,
				services: [
					{
						ref: "1A02",
						actions: [
							{ kind: "startNewService", time: 6 * 3600, fromRef: "1A01" },
							{ kind: "stop", location, depart: 6 * 3600 + 60 },
							{ kind: "finishRemainHere" },
						],
					},
				],
			},
		});
		exportRailosTimetable();
		const [blob, name] = vi.mocked(downloadBlob).mock.calls.at(-1) ?? [];
		if (!blob || !name) throw new Error("nothing was downloaded");
		return { bytes: new Uint8Array(await blob.arrayBuffer()), name };
	};

	it("downloads one byte a character, which the import reads back", async () => {
		const { bytes, name } = await exportOf("Sundays", "Café – £");
		expect(name).toBe("Sundays.ttb");
		expect(Buffer.from(bytes).toString("latin1")).toBe(
			"06:00\r\n\x001A02,06:00;Sns;1A01,06:01;Caf\xe9 \x96 \xa3,Frh\0",
		);
		expect(convertRailosFiles([{ name, bytes }]).timetable?.data).toEqual(
			useTimetableStore.getState().timetable,
		);
		expect(useImportNoticeStore.getState().warnings).toEqual([]);
	});

	it("reports what was changed, title included", async () => {
		const { name } = await exportOf("Mon/Fri", "A;B");
		expect(name).toBe("Mon-Fri.ttb");
		expect(useImportNoticeStore.getState()).toMatchObject({
			fileNames: ["Mon-Fri.ttb"],
			exported: true,
			warnings: [
				'The title "Mon/Fri" was written as "Mon-Fri".',
				'Service "1A02": the location "A;B" was written as "A B".',
			],
		});
	});

	it("names an untitled timetable", async () => {
		expect((await exportOf(undefined, "Halt")).name).toBe("timetable.ttb");
		expect((await exportOf(" . ", "Halt")).name).toBe("timetable.ttb");
	});

	it("writes every byte as the import decodes it", () => {
		const all = Uint8Array.from({ length: 256 }, (_, byte) => byte);
		expect(encodeRailosText(new TextDecoder("latin1").decode(all))).toEqual(
			all,
		);
	});
});
