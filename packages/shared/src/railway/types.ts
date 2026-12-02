/** why: serialized as "family,pointSize", the string QFont.toString() wrote, so an old save still loads. */
export interface FontInfo {
	family: string;
	pointSize: number;
	bold?: boolean;
	italic?: boolean;
	underline?: boolean;
	strikethrough?: boolean;
	/** why: a CSS hex fill; the renderer uses --foreground when this is absent. */
	color?: string;
}

export interface Point {
	x: number;
	y: number;
}

export type TextSelectionPrompt = (options: string[]) => string | null;

export type MessageCallback = (
	type: "success" | "error" | "info",
	message: string,
) => void;
