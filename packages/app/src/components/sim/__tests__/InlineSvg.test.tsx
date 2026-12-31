// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InlineSvg, useRecoloredSvg } from "#/components/sim/InlineSvg";
import { trackArt } from "#/lib/trackArt";

function Loaded({
	filename,
	onRender,
}: {
	filename: string | null;
	onRender?: (markup: string | null) => void;
}) {
	const markup = useRecoloredSvg(filename);
	onRender?.(markup);
	if (!markup) return <span>empty</span>;
	return <InlineSvg markup={markup} />;
}

afterEach(() => {
	cleanup();
	vi.restoreAllMocks();
});

describe("InlineSvg", () => {
	it("inserts the svg and drops scripts", () => {
		const { container } = render(
			<InlineSvg markup='<svg data-token="art"><script>bad()</script><rect /></svg>' />,
		);
		const svg = container.querySelector("svg");
		expect(svg?.getAttribute("data-token")).toBe("art");
		expect(container.querySelector("script")).toBeNull();
		expect(container.querySelector("rect")).not.toBeNull();
	});

	it("replaces the svg when the markup changes", () => {
		const { container, rerender } = render(
			<InlineSvg markup='<svg data-token="one"></svg>' />,
		);
		expect(container.querySelector("svg")?.getAttribute("data-token")).toBe(
			"one",
		);
		rerender(<InlineSvg markup='<svg data-token="two"></svg>' />);
		expect(container.querySelector("svg")?.getAttribute("data-token")).toBe(
			"two",
		);
		expect(container.querySelectorAll("svg")).toHaveLength(1);
	});
});

describe("useRecoloredSvg", () => {
	const showArt = (art: ReadonlyMap<string, string> | null) =>
		vi.spyOn(trackArt, "current").mockReturnValue(art);

	it("has the svg on the first render once the art is loaded", () => {
		showArt(new Map([["tile.svg", '<svg data-token="tile"></svg>']]));
		const seen: (string | null)[] = [];
		render(<Loaded filename="tile.svg" onRender={(m) => seen.push(m)} />);
		expect(seen).toEqual(['<svg data-token="tile"></svg>']);
	});

	it("fills in when the art arrives later", () => {
		let arrive = () => {};
		vi.spyOn(trackArt, "subscribe").mockImplementation((onLoaded) => {
			arrive = onLoaded;
			return () => {};
		});
		showArt(null);
		const { container } = render(<Loaded filename="tile.svg" />);
		expect(container.textContent).toBe("empty");
		showArt(new Map([["tile.svg", '<svg data-token="tile"></svg>']]));
		act(() => arrive());
		expect(container.querySelector("svg")?.getAttribute("data-token")).toBe(
			"tile",
		);
	});

	it.each(["gone.svg", null])("renders nothing for %s", (filename) => {
		showArt(new Map());
		const { container } = render(<Loaded filename={filename} />);
		expect(container.textContent).toBe("empty");
	});
});
