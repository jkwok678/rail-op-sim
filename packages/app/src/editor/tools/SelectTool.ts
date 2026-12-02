import type { EditorTool } from "#/editor/tools/Tool";

/**
 * why: every mode other than railway puts the tool back here, and it edits
 * nothing. Hover tooltips still run, because the controller owns those.
 */
export class SelectTool implements EditorTool {
	cursor(): string {
		return "";
	}

	clear(): void {}
}
