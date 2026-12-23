import {
	deserializeMap,
	Map as Map_,
	type MapPiece,
	parseSerializedMap,
	type SerializedMap,
} from "@rail-op-sim/shared";
import { z } from "zod";

const STORAGE_KEY = "copied-piece";

const entrySchema = z.object({
	id: z.string(),
	width: z.int().positive(),
	height: z.int().positive(),
	contents: z.unknown(),
});

function cellsNamedIn(contents: SerializedMap): [number, number][] {
	const { tracks, namedLocations, concourses, parapets } = contents;
	const elements = [...tracks, ...namedLocations, ...concourses, ...parapets];
	return [
		...elements.map(({ x, y }): [number, number] => [x, y]),
		...tracks.flatMap(({ linkedTo }) => (linkedTo ? [linkedTo] : [])),
	];
}

/** why: only the area under the piece is cleared for it, so track outside its size would land on what is there. Labels may lie anywhere. */
function fitsItsSize({ width, height, contents }: MapPiece): boolean {
	const isIndexBelow = (size: number, index: number) =>
		Number.isInteger(index) && index >= 0 && index < size;
	return cellsNamedIn(contents).every(
		([x, y]) => isIndexBelow(width, x) && isIndexBelow(height, y),
	);
}

/** why: any page of this site can write here, and so can an older or newer version of the app. */
function parseEntry(entry: string): MapPiece | null {
	try {
		const { width, height, contents } = entrySchema.parse(JSON.parse(entry));
		const piece = { width, height, contents: parseSerializedMap(contents) };
		if (!fitsItsSize(piece)) return null;
		// why: the schema checks shapes, not that the parts fit together. One that cannot be built would otherwise stay in this tab and fail at every paste.
		deserializeMap(piece.contents, new Map_());
		return piece;
	} catch {
		return null;
	}
}

function readEntry(): string | null {
	try {
		return localStorage.getItem(STORAGE_KEY);
	} catch {
		return null;
	}
}

function removeEntry(): void {
	try {
		localStorage.removeItem(STORAGE_KEY);
	} catch {
		// why: storage that is blocked holds nothing another tab could read.
	}
}

/** why: the last piece copied in any tab. Storage can be full or blocked, so each tab also keeps its own. */
export class PieceClipboard {
	/** why: what was stored when this tab last copied or pasted. Anything else came from another tab since. */
	private known: string | null = null;

	/** why: says whether other tabs can read it, as only the caller can tell the author. */
	write({ width, height, contents }: MapPiece): boolean {
		let stored = true;
		try {
			// why: the id tells this copy from another of the same piece.
			const id = crypto.randomUUID();
			const entry = JSON.stringify({ id, width, height, contents });
			localStorage.setItem(STORAGE_KEY, entry);
		} catch {
			// why: an older piece left here could be turned in its own tab, and would then pass for newer than this one.
			removeEntry();
			stored = false;
		}
		this.known = readEntry();
		return stored;
	}

	/** why: a turn is not a copy, so it must not replace what another tab has copied since. */
	rewrite(piece: MapPiece): void {
		if (this.known !== null && readEntry() === this.known) this.write(piece);
	}

	/** why: null leaves this tab with the piece it has, also when the entry is damaged. */
	readFromOtherTab(): MapPiece | null {
		const entry = readEntry();
		if (entry === null || entry === this.known) return null;
		const piece = parseEntry(entry);
		if (piece) this.known = entry;
		return piece;
	}
}
