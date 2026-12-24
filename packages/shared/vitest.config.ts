import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		coverage: {
			// why: a file no test loads must count as uncovered, not go unlisted.
			include: ["src/**/*.ts"],
			// why: test code runs whenever tests do, so it would hide a drop in the code under test.
			exclude: ["**/__tests__/**", "src/testing/**", "**/*.d.ts"],
			// why: just under what the tests reach, as the property tests vary a little from run to run. Raise them as coverage grows.
			thresholds: { lines: 99, statements: 97.5, branches: 93.5, functions: 98.5 },
		},
	},
});
