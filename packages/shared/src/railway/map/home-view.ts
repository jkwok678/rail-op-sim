/**
 * why: the edges of the view in cells, +Y up, with a cell's centre on its whole
 * coordinate. A rectangle suits a window of any size, where a zoom level would
 * not, and its edges seldom fall between two cells.
 */
export interface HomeView {
	readonly left: number;
	readonly bottom: number;
	readonly right: number;
	readonly top: number;
}

export const sameHomeView = (a: HomeView | null, b: HomeView | null): boolean =>
	a?.left === b?.left &&
	a?.bottom === b?.bottom &&
	a?.right === b?.right &&
	a?.top === b?.top;
