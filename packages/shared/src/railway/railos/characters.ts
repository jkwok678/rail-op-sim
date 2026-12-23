/** why: RailOS files are in the Windows character set, which is Latin-1 except for these 32 bytes from 0x80. */
const WINDOWS_CHARACTERS =
	"€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";
const FIRST_WINDOWS_BYTE = 0x80;

function byteOf(char: string): number | undefined {
	const code = char.codePointAt(0) ?? 0;
	if (code < FIRST_WINDOWS_BYTE || (code >= 0xa0 && code <= 0xff)) return code;
	const index = WINDOWS_CHARACTERS.indexOf(char);
	return index < 0 ? undefined : FIRST_WINDOWS_BYTE + index;
}

export function encodeRailosText(text: string): Uint8Array<ArrayBuffer> {
	const unknown = "?".charCodeAt(0);
	return Uint8Array.from([...text], (char) => byteOf(char) ?? unknown);
}

/** why: a NUL would end the entry, and RailOS refuses a file with other control characters. */
export function knownCharacters(text: string): string {
	const known = [...text].map((char) => {
		if (char < " " || char === "\u007f") return " ";
		return byteOf(char) === undefined ? "?" : char;
	});
	return known.join("");
}

/** why: a comma or semicolon would end the field early. */
export function plainText(text: string): string {
	return knownCharacters(text)
		.replace(/\s*[,;]\s*/g, " ")
		.trim();
}
