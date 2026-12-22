export const plural = (n: number, word: string): string =>
	`${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
