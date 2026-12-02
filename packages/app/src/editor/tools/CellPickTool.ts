import type { EditorTool, ToolContext, ToolPointer } from "#/editor/tools/Tool";
import { debugLog } from "#/lib/debugLogger";

/**
 * why: the controller hands this one primary click whenever a timetable cell
 * pick is pending, ahead of the active tool, because the user asked for that
 * click. It is not a tool the user picks, and the map stays on its own tool.
 */
export class CellPickTool implements EditorTool {
	constructor(private readonly ctx: ToolContext) {}

	cursor(): string {
		return "";
	}

	click(p: ToolPointer): void {
		const timetable = this.ctx.stores.timetable.getState();
		const field = timetable.pendingCellPick?.field ?? "?";
		timetable.completeCellPick(p.cell, this.ctx.map);
		debugLog(
			"placement",
			`cell pick → (${p.cell.gx},${p.cell.gy}) into ${field}`,
		);
	}

	clear(): void {}
}
