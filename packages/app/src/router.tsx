import { createRouter as createTanStackRouter } from "@tanstack/react-router";
import {
	createIsomorphicFn,
	getGlobalStartContext,
} from "@tanstack/react-start";
import { z } from "zod";
import {
	RouteError,
	RouteNotFound,
	RoutePending,
} from "#/components/RouteFallbacks";
import { routeTree } from "./routeTree.gen";

// why: zod probes for `new Function` on first parse, which the CSP reports as a violation. Jitless skips the probe.
z.config({ jitless: true });

/** why: the server takes the nonce its CSP header names; the client reads it back so hydration matches. */
const getNonce = createIsomorphicFn()
	.server(() => getGlobalStartContext()?.nonce)
	.client(
		() =>
			document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')
				?.content,
	);

export function getRouter() {
	const nonce = getNonce();
	const router = createTanStackRouter({
		routeTree,
		ssr: nonce ? { nonce } : {},
		scrollRestoration: true,
		defaultPreload: "intent",
		defaultPreloadStaleTime: 0,
		defaultErrorComponent: RouteError,
		defaultNotFoundComponent: RouteNotFound,
		defaultPendingComponent: RoutePending,
	});

	return router;
}

declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof getRouter>;
	}
}
