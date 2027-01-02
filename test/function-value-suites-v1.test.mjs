import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { judge } from "../bin/std-async-judge.mjs";

for (const suite of ["lambda-variables-v1", "susp-function-values-v1", "channel-words-v1", "try-values-v1"]) {
  const dir = join(import.meta.dirname, "..", "fixtures", suite);
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));

  test(`${suite}: every fixture is listed once and covers a stated requirement`, () => {
    assert.deepEqual(manifest.cases.map(c => c.source).sort(),
      readdirSync(dir).filter(f => f.endsWith(".atto")).sort());
    assert.deepEqual([...new Set(manifest.cases.flatMap(c => c.plan_ids))].sort(),
      Object.keys(manifest.requirements).sort());
  });

  test(`${suite}: a program that runs, or is refused for another reason, does not count as a rejection`, () => {
    for (const c of manifest.cases.filter(c => c.expect === "fail")) {
      assert.ok(c.before_guest_code && readFileSync(join(dir, c.source), "utf8").includes('println("ran")'), c.source);
      assert.ok(judge(c, { status: 1, stderr: c.text[0] }), c.source);
      assert.equal(judge(c, { status: 42, stdout: "ran" }), false, c.source);
      assert.equal(judge(c, { status: 1, stderr: "E_PARSE: unexpected token" }), false, c.source);
    }
  });
}
