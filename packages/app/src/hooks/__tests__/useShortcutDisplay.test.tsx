// @vitest-environment jsdom

import { cleanup, renderHook } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import {
	useShortcutDisplay,
	useShortcutKeys,
} from "#/hooks/useShortcutDisplay";
import { shortcutDisplay, shortcutKeys } from "#/lib/shortcuts";

function ServerProbe() {
	return <span>{useShortcutDisplay("save")}</span>;
}

afterEach(cleanup);

describe("useShortcutDisplay", () => {
	it("shows a platform shortcut once the client has rendered", () => {
		const display = renderHook(() => useShortcutDisplay("save"));
		expect(display.result.current).toBe(shortcutDisplay("save"));
		const keys = renderHook(() => useShortcutKeys("save"));
		expect(keys.result.current).toEqual(shortcutKeys("save"));
	});

	it("holds a platform shortcut back on the server", () => {
		expect(renderToString(<ServerProbe />)).toBe("<span></span>");
	});
});
