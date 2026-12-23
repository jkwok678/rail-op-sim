/**
 * why: shared builds without the DOM lib, so an engine import of a browser-only
 * API fails the typecheck. A name belongs here only when workers and Node have
 * it too.
 */

declare function structuredClone<T>(
	value: T,
	options?: { transfer?: readonly unknown[] },
): T;

declare function atob(data: string): string;
declare function btoa(data: string): string;

interface Console {
	debug(...data: unknown[]): void;
	error(...data: unknown[]): void;
	info(...data: unknown[]): void;
	log(...data: unknown[]): void;
	warn(...data: unknown[]): void;
}

declare var console: Console;
