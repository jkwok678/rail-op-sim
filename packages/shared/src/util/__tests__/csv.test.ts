import { describe, expect, it } from "vitest";
import { toCsv } from "../csv";

describe("toCsv", () => {
	it("starts with a byte order mark and ends every row", () => {
		expect(toCsv([["a", "", "b"], [], ["é"]])).toBe("\uFEFFa,,b\r\n\r\né\r\n");
	});

	it.each([
		["a comma", "a,b", '"a,b"'],
		["a semicolon", "a;b", '"a;b"'],
		["a quotation mark", 'a "b"', '"a ""b"""'],
		["a new line", "a\nb", '"a\nb"'],
	])("quotes %s", (_, value, expected) => {
		expect(toCsv([[value]])).toBe(`\uFEFF${expected}\r\n`);
	});

	it.each(["=1+1", "+1", "-1", "@SUM(A1)"])(
		"stops %s from running as a formula",
		(value) => {
			expect(toCsv([[value]])).toBe(`\uFEFF'${value}\r\n`);
		},
	);

	it("quotes a formula as well when it needs both", () => {
		expect(toCsv([['=HYPERLINK("x","y")']])).toBe(
			`\uFEFF"'=HYPERLINK(""x"",""y"")"\r\n`,
		);
	});

	it("leaves the same characters alone further in", () => {
		expect(toCsv([["a=b-c+d@e"]])).toBe("\uFEFFa=b-c+d@e\r\n");
	});
});
