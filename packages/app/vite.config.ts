import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vitest/config";

const config = defineConfig({
	resolve: { tsconfigPaths: true },
	// zod is only imported by the engine worker, which the dependency scan
	// at startup does not crawl. Found late, it is re-optimised mid-session and
	// the worker's import of the old bundle 504s, so operate mode never loads.
	optimizeDeps: { include: ["zod"] },
	test: {
		coverage: {
			thresholds: {
				// why: the engine's worker and its messages are backend code, held to a minimum like packages/shared.
				"src/{host,transport}/*.ts": {
					lines: 98,
					statements: 96,
					branches: 90,
					functions: 92,
				},
			},
		},
	},
	plugins: [
		devtools(),
		tailwindcss(),
		tanstackStart(),
		nitro({
			compressPublicAssets: { gzip: true, brotli: true },
			// why: on every response, static assets included. The CSP needs a per-page nonce, so src/start.ts sets it.
			routeRules: {
				"/**": {
					headers: {
						"X-Content-Type-Options": "nosniff",
						"X-Frame-Options": "DENY",
						"Referrer-Policy": "strict-origin-when-cross-origin",
						"Permissions-Policy":
							"camera=(), microphone=(), geolocation=(), payment=(), usb=()",
						"Strict-Transport-Security": "max-age=31536000",
					},
				},
			},
		}),
		viteReact(),
		babel({ presets: [reactCompilerPreset()] }),
	],
});

export default config;
