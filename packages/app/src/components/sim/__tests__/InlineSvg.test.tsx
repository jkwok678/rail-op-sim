// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { Suspense } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { InlineSvg, useRecoloredSvg } from "#/components/sim/InlineSvg";

function Loaded({ token }: { token: string }) {
	const markup = useRecoloredSvg(token, async (key) => {
		if (key === "bad") throw new Error("missing");
		return `<svg data-token="${key}"></svg>`;
	});
	if (!markup) return <span>empty</span>;
	return <InlineSvg markup={markup} />;
}

afterEach(cleanup);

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
	it("renders the loaded svg", async () => {
		const host = document.createElement("div");
		document.body.appendChild(host);
		const root = createRoot(host);
		await act(async () => {
			root.render(
				<Suspense fallback={<span>loading</span>}>
					<Loaded token="tile" />
				</Suspense>,
			);
		});
		expect(host.querySelector("svg")?.getAttribute("data-token")).toBe("tile");
		root.unmount();
	});

	it("renders nothing when the load fails", async () => {
		const host = document.createElement("div");
		document.body.appendChild(host);
		const root = createRoot(host);
		await act(async () => {
			root.render(
				<Suspense fallback={<span>loading</span>}>
					<Loaded token="bad" />
				</Suspense>,
			);
		});
		expect(host.textContent).toBe("empty");
		root.unmount();
	});
});
