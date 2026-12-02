import { useState } from "react";

export function useChanged<T>(value: T): boolean {
	const [previous, setPrevious] = useState(value);
	if (Object.is(previous, value)) return false;
	setPrevious(value);
	return true;
}
