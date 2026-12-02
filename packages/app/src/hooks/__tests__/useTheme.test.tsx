// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useTheme } from "#/hooks/useTheme";
import { installBrowserStubs } from "#/test/browser-stubs";

installBrowserStubs();

afterEach(() => {
	cleanup();
	localStorage.clear();
	document.documentElement.classList.remove("dark");
});

describe("useTheme", () => {
	it("applies a stored theme", () => {
		localStorage.setItem("theme", "dark");
		const { result } = renderHook(() => useTheme());
		expect(result.current.theme).toBe("dark");
		expect(document.documentElement.classList.contains("dark")).toBe(true);
	});

	it("applies the theme it switches to", () => {
		localStorage.setItem("theme", "light");
		const { result } = renderHook(() => useTheme());
		expect(result.current.theme).toBe("light");

		act(() => result.current.toggle());
		expect(result.current.theme).toBe("dark");
		expect(document.documentElement.classList.contains("dark")).toBe(true);
		expect(localStorage.getItem("theme")).toBe("dark");

		act(() => result.current.toggle());
		expect(result.current.theme).toBe("light");
		expect(document.documentElement.classList.contains("dark")).toBe(false);
		expect(localStorage.getItem("theme")).toBe("light");
	});
});
