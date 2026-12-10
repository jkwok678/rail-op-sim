import { createMiddleware, createStart } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";

/** why: a fresh unguessable nonce per page, so only the scripts this server rendered can run. */
function createNonce(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return btoa(String.fromCharCode(...bytes));
}

/**
 * why: Pixi workers and textures load from blob: and data: URLs, Radix sets
 * inline styles, and styles.css pulls its fonts from Google Fonts, so those
 * stay allowed. Everything else is same-origin.
 */
function contentSecurityPolicy(nonce: string): string {
	return [
		"default-src 'self'",
		`script-src 'self' 'nonce-${nonce}'`,
		"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
		"img-src 'self' data: blob:",
		"font-src 'self' data: https://fonts.gstatic.com",
		"connect-src 'self' data: blob:",
		"worker-src 'self' blob:",
		"object-src 'none'",
		"base-uri 'self'",
		"form-action 'self'",
		"frame-ancestors 'none'",
	].join("; ");
}

const cspMiddleware = createMiddleware().server(({ next }) => {
	const nonce = createNonce();
	// why: Vite's dev server injects inline scripts and HMR without a nonce, so the policy is production only.
	if (import.meta.env.PROD) {
		setResponseHeader("Content-Security-Policy", contentSecurityPolicy(nonce));
	}
	return next({ context: { nonce } });
});

export const startInstance = createStart(() => ({
	requestMiddleware: [cspMiddleware],
}));
