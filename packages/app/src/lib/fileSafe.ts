/** why: the characters Windows refuses in a file name, since RailOS runs there. */
export const fileSafe = (title: string): string =>
	title.replace(/[\\/:*?"<>|\p{Cc}]/gu, "-").replace(/^\s+|[\s.]+$/g, "");
