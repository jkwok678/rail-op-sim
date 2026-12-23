/** why: without it, Excel misreads accented letters. */
const BYTE_ORDER_MARK = "\uFEFF";

/** why: a spreadsheet runs a cell that starts like this as a formula, and a shared timetable may be written by a stranger. */
const FORMULA_START = /^[=+\-@\t\r\n]/;

/** why: Excel splits at semicolons instead of commas in some countries, so they are quoted too. */
const NEEDS_QUOTES = /[",;\r\n]/;

function csvCell(value: string): string {
	const text = FORMULA_START.test(value) ? `'${value}` : value;
	return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export const toCsv = (rows: string[][]): string =>
	BYTE_ORDER_MARK +
	rows.map((row) => `${row.map(csvCell).join(",")}\r\n`).join("");
