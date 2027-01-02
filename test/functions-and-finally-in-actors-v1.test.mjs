import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { judge } from "../bin/std-async-judge.mjs";

for (const suite of ["error-from-finally-v1", "functions-in-actors-v1"]) {
  const dir = join(import.meta.dirname, "..", "fixtures", suite);
  const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));

  test(`${suite}: every fixture is listed once and covers a stated requirement`, () => {
    assert.deepEqual(manifest.cases.map(c => c.source).sort(),
      readdirSync(dir).filter(f => f.endsWith(".atto")).sort());
    assert.deepEqual([...new Set(manifest.cases.flatMap(c => c.plan_ids))].sort(),
      Object.keys(manifest.requirements).sort());
  });

  test(`${suite}: only the whole output passes`, () => {
    for (const c of manifest.cases) {
      assert.ok(judge(c, { status: 0, stdout: c.text }), c.source);
      assert.equal(judge(c, { status: 1, stdout: c.text }), false);
      assert.equal(judge(c, { status: 0, stdout: c.text.replace("end\n", "WRONG cleanup\nend\n") + "WRONG" }), false);
    }
  });
}
