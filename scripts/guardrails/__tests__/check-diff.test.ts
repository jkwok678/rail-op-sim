import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

function list(bucket?: string) {
	const args = ["scripts/guardrails/check-diff.ts", "--list"];
	if (bucket !== undefined) args.push(bucket);
	return spawnSync(process.execPath, args, { cwd: ROOT, encoding: "utf8" });
}

describe("guardrails --list", () => {
	it("prints one bucket and exits 0", () => {
		const result = list("type assertion");
		assert.equal(result.status, 0, result.stderr);
		assert.match(result.stdout, / {2}type assertion {2}/);
		assert.doesNotMatch(result.stdout, /unmarked comments/);
		assert.doesNotMatch(result.stdout, /sim-bridge\.ts:\d+ {2}as any/);
	});

	it("exits 0 when the bucket matches nothing", () => {
		const result = list("as any");
		assert.equal(result.status, 0, result.stderr);
		assert.equal(result.stdout, "");
	});
});
