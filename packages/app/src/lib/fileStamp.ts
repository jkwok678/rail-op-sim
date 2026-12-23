const pad = (n: number): string => String(n).padStart(2, "0");

/** why: RailOS's `dd-mm-yyyy hh.nn.ss`, which avoids the characters Windows refuses in a file name. */
export const fileStamp = (at: Date): string =>
	`${pad(at.getDate())}-${pad(at.getMonth() + 1)}-${at.getFullYear()} ${pad(at.getHours())}.${pad(at.getMinutes())}.${pad(at.getSeconds())}`;
