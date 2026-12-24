/** why: Vite reads the file, as this package has none of Node's file APIs. */
declare module "*?raw" {
	const text: string;
	export default text;
}
